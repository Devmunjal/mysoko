package server

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/mysoko/backend/internal/auth"
	"golang.org/x/crypto/bcrypt"
)

type tokenPair struct {
	AccessToken  string    `json:"accessToken"`
	RefreshToken string    `json:"refreshToken"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

// newSession creates a session row and returns access + refresh tokens.
// Refresh token format: "<sid>.<secret>", only sha256(secret) is stored.
func (s *Server) newSession(ctx context.Context, r *http.Request, role string, id int64) (*tokenPair, error) {
	sid := auth.RandomToken(18)
	secret := auth.RandomToken(32)
	_, err := s.db.Exec(ctx, `INSERT INTO sessions(id,subject_type,subject_id,refresh_hash,user_agent,ip,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,
		sid, role, id, auth.SHA256(secret), trimLen(r.UserAgent(), 200), clientIP(r), time.Now().Add(s.cfg.RefreshTTL))
	if err != nil {
		return nil, err
	}
	access, exp, err := s.tokens.IssueAccess(role, id, sid)
	if err != nil {
		return nil, err
	}
	return &tokenPair{AccessToken: access, RefreshToken: sid + "." + secret, ExpiresAt: exp}, nil
}

func validApp(app string) bool { return app == "user" || app == "partner" || app == "rider" }

// accountTable maps an app / role to the table holding its accounts.
func accountTable(app string) string {
	switch app {
	case "partner":
		return "partners"
	case "rider":
		return "riders"
	}
	return "users"
}

// POST /api/v1/auth/otp/send {phone, app}
func (s *Server) otpSend(w http.ResponseWriter, r *http.Request) error {
	var in struct{ Phone, App string }
	if err := decode(r, &in); err != nil {
		return err
	}
	phone, err := auth.NormalizePhone(in.Phone)
	if err != nil {
		return errBad(err.Error())
	}
	if !validApp(in.App) {
		return errBad("invalid app")
	}
	ctx := r.Context()
	// Blocked accounts can't even request an OTP.
	if blocked, _ := s.isBlocked(ctx, in.App, phone); blocked {
		var dues bool
		if in.App == "partner" {
			s.db.QueryRow(ctx, `SELECT blocked_for_dues FROM partners WHERE phone=$1`, phone).Scan(&dues)
		}
		if !dues { // dues-blocked partners may still log in, but only to pay
			return errForbidden("this number has been blocked. contact support")
		}
	}
	// Throttle: per phone 1 per 30s and 5 per hour, per IP 20 per hour.
	if !s.lim.allow("otp30:"+phone, 1, 30*time.Second) {
		return errTooMany("please wait 30 seconds before requesting another OTP")
	}
	if !s.lim.allow("otph:"+phone, 5, time.Hour) || !s.lim.allow("otpip:"+clientIP(r), 20, time.Hour) {
		return errTooMany("too many OTP requests, try again later")
	}
	code := auth.NewOTP()
	if _, err := s.db.Exec(ctx, `UPDATE otp_codes SET consumed=true WHERE phone=$1 AND app=$2 AND consumed=false`, phone, in.App); err != nil {
		return err
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO otp_codes(phone,app,code_hash,expires_at) VALUES($1,$2,$3,$4)`,
		phone, in.App, auth.HashOTP(s.cfg.JWTSecret, phone, in.App, code), time.Now().Add(s.cfg.OTPTTL)); err != nil {
		return err
	}
	if err := s.sms.SendOTP(ctx, phone, code); err != nil {
		return err
	}
	return ok(w, map[string]any{"sent": true, "expiresInSec": int(s.cfg.OTPTTL.Seconds())})
}

func (s *Server) isBlocked(ctx context.Context, app, phone string) (bool, error) {
	var status string
	err := s.db.QueryRow(ctx, `SELECT status FROM `+accountTable(app)+` WHERE phone=$1`, phone).Scan(&status)
	if err == pgx.ErrNoRows {
		return false, nil
	}
	return status == "blocked", err
}

// POST /api/v1/auth/otp/verify {phone, app, code}
func (s *Server) otpVerify(w http.ResponseWriter, r *http.Request) error {
	var in struct{ Phone, App, Code string }
	if err := decode(r, &in); err != nil {
		return err
	}
	phone, err := auth.NormalizePhone(in.Phone)
	if err != nil {
		return errBad(err.Error())
	}
	if !validApp(in.App) {
		return errBad("invalid app")
	}
	in.Code = strings.TrimSpace(in.Code)
	if !s.lim.allow("otpv:"+phone, 10, 15*time.Minute) {
		return errTooMany("too many attempts, try again later")
	}
	ctx := r.Context()

	devOK := !s.cfg.IsProd() && s.cfg.DevOTP != "" && auth.ConstEq(in.Code, s.cfg.DevOTP)
	if !devOK {
		var id int64
		var hash string
		var attempts int
		err := s.db.QueryRow(ctx, `SELECT id, code_hash, attempts FROM otp_codes WHERE phone=$1 AND app=$2 AND consumed=false AND expires_at>now() ORDER BY created_at DESC LIMIT 1`,
			phone, in.App).Scan(&id, &hash, &attempts)
		if err == pgx.ErrNoRows {
			return errBad("OTP expired, request a new one")
		} else if err != nil {
			return err
		}
		if attempts >= s.cfg.OTPMaxAttempts {
			s.db.Exec(ctx, `UPDATE otp_codes SET consumed=true WHERE id=$1`, id)
			return errBad("too many wrong attempts, request a new OTP")
		}
		if !auth.ConstEq(auth.HashOTP(s.cfg.JWTSecret, phone, in.App, in.Code), hash) {
			s.db.Exec(ctx, `UPDATE otp_codes SET attempts=attempts+1 WHERE id=$1`, id)
			return errBad("wrong OTP")
		}
		if _, err := s.db.Exec(ctx, `UPDATE otp_codes SET consumed=true WHERE id=$1`, id); err != nil {
			return err
		}
	}

	var subjectID int64
	var status string
	var isNew bool
	err = s.db.QueryRow(ctx, `INSERT INTO `+accountTable(in.App)+`(phone) VALUES($1) ON CONFLICT (phone) DO UPDATE SET updated_at=now() RETURNING id, status, (xmax = 0)`, phone).
		Scan(&subjectID, &status, &isNew)
	if err != nil {
		return err
	}
	duesBlocked := false
	if status == "blocked" {
		if in.App == "partner" {
			s.db.QueryRow(ctx, `SELECT blocked_for_dues FROM partners WHERE id=$1`, subjectID).Scan(&duesBlocked)
		}
		if !duesBlocked {
			return errForbidden("this number has been blocked. contact support")
		}
	}
	tp, err := s.newSession(ctx, r, in.App, subjectID)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"tokens": tp, "isNew": isNew, "status": status, "duesBlocked": duesBlocked})
}

// POST /api/v1/auth/refresh {refreshToken} — rotates the refresh secret.
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := decode(r, &in); err != nil {
		return err
	}
	sid, secret, found := strings.Cut(in.RefreshToken, ".")
	if !found {
		return errUnauth("invalid refresh token")
	}
	ctx := r.Context()
	var role, hash string
	var id int64
	err := s.db.QueryRow(ctx, `SELECT subject_type, subject_id, refresh_hash FROM sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()`, sid).Scan(&role, &id, &hash)
	if err != nil {
		return errUnauth("session ended, please login again")
	}
	if !auth.ConstEq(auth.SHA256(secret), hash) {
		// Reuse of an old refresh token: assume theft, kill the session.
		s.db.Exec(ctx, `UPDATE sessions SET revoked_at=now() WHERE id=$1`, sid)
		return errUnauth("session ended, please login again")
	}
	newSecret := auth.RandomToken(32)
	if _, err := s.db.Exec(ctx, `UPDATE sessions SET refresh_hash=$2, last_used_at=now() WHERE id=$1`, sid, auth.SHA256(newSecret)); err != nil {
		return err
	}
	access, exp, err := s.tokens.IssueAccess(role, id, sid)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"tokens": tokenPair{AccessToken: access, RefreshToken: sid + "." + newSecret, ExpiresAt: exp}})
}

// POST /api/v1/{role}/logout — revokes the current session.
func (s *Server) logout(w http.ResponseWriter, r *http.Request) error {
	p := principal(r)
	_, err := s.db.Exec(r.Context(), `UPDATE sessions SET revoked_at=now() WHERE id=$1`, p.SID)
	if err != nil {
		return err
	}
	return ok(w, map[string]any{"ok": true})
}

// POST /api/v1/admin/auth/login {email, password}
func (s *Server) adminLogin(w http.ResponseWriter, r *http.Request) error {
	var in struct{ Email, Password string }
	if err := decode(r, &in); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !s.lim.allow("adminlogin:"+clientIP(r), 10, 15*time.Minute) || !s.lim.allow("adminlogin:"+email, 10, 15*time.Minute) {
		return errTooMany("too many login attempts, try again in 15 minutes")
	}
	ctx := r.Context()
	var id int64
	var hash, status, name, role string
	err := s.db.QueryRow(ctx, `SELECT id, password_hash, status, name, role FROM admins WHERE lower(email)=$1`, email).Scan(&id, &hash, &status, &name, &role)
	if err == pgx.ErrNoRows {
		bcrypt.CompareHashAndPassword([]byte("$2a$12$C6UzMDM.H6dfI/f/IKcEeO7Dxx3lHAmQ4nZpJ0y0oZ8m3UqGZ3S7a"), []byte(in.Password)) // equalize timing
		return errUnauth("wrong email or password")
	} else if err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) != nil {
		return errUnauth("wrong email or password")
	}
	if status != "active" {
		return errForbidden("admin account disabled")
	}
	tp, err := s.newSession(ctx, r, "admin", id)
	if err != nil {
		return err
	}
	s.audit(r, id, "login", "admin", id, nil)
	return ok(w, map[string]any{"tokens": tp, "admin": map[string]any{"id": id, "email": email, "name": name, "role": role}})
}
