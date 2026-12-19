package server

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

var trustProxy = os.Getenv("TRUST_PROXY") == "true"

type ctxKey int

const principalKey ctxKey = 1

// Principal is the authenticated caller.
type Principal struct {
	Role      string // user | partner | admin
	ID        int64
	SID       string
	AdminRole string // super | ops | support (admins only)
	Status    string // for partners: pending/approved...
}

func principal(r *http.Request) *Principal {
	p, _ := r.Context().Value(principalKey).(*Principal)
	return p
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(s int) { w.status = s; w.ResponseWriter.WriteHeader(s) }

func (s *Server) logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		slog.Info("http", "method", r.Method, "path", r.URL.Path, "status", sw.status, "dur", time.Since(start).String(), "ip", clientIP(r))
	})
}

func (s *Server) recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				slog.Error("panic", "v", v, "stack", string(debug.Stack()))
				writeJSON(w, 500, map[string]any{"error": "something went wrong"})
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (s *Server) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; frame-ancestors 'none'")
		h.Set("Cross-Origin-Resource-Policy", "cross-origin")
		if s.cfg.IsProd() {
			h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}

// cors only allows configured browser origins (admin panel). Mobile apps don't send Origin.
func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && slices.Contains(s.cfg.AllowedOrigins, origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			h.Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// --- rate limiting (in-memory fixed window; use Redis when running multiple instances) ---

type limiter struct {
	mu   sync.Mutex
	hits map[string]*window
}

type window struct {
	count int
	reset time.Time
}

func newLimiter() *limiter {
	l := &limiter{hits: map[string]*window{}}
	go func() {
		for range time.Tick(time.Minute) {
			l.mu.Lock()
			now := time.Now()
			for k, w := range l.hits {
				if now.After(w.reset) {
					delete(l.hits, k)
				}
			}
			l.mu.Unlock()
		}
	}()
	return l
}

// allow returns false when key exceeded max hits within per.
func (l *limiter) allow(key string, max int, per time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	w, ok := l.hits[key]
	if !ok || now.After(w.reset) {
		l.hits[key] = &window{count: 1, reset: now.Add(per)}
		return true
	}
	w.count++
	return w.count <= max
}

func (s *Server) rateLimit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.lim.allow("ip:"+clientIP(r), 300, time.Minute) {
			writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "too many requests, slow down"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

// --- authentication ---

// authed requires a valid access token of the given role, a live session and a non-blocked account.
func (s *Server) authed(role string, fn handler) http.HandlerFunc { return s.authedX(role, false, fn) }

// authedX: allowDues lets a partner blocked only for unpaid subscription reach billing endpoints, so they can pay.
func (s *Server) authedX(role string, allowDues bool, fn handler) http.HandlerFunc {
	return s.h(func(w http.ResponseWriter, r *http.Request) error {
		hdr := r.Header.Get("Authorization")
		tok, found := strings.CutPrefix(hdr, "Bearer ")
		if !found || tok == "" {
			return errUnauth("login required")
		}
		c, err := s.tokens.ParseAccess(tok)
		if err != nil || c.Role != role {
			return errUnauth("invalid or expired token")
		}
		id, err := strconv.ParseInt(c.Subject, 10, 64)
		if err != nil {
			return errUnauth("invalid token")
		}
		p := &Principal{Role: role, ID: id, SID: c.SID}
		ctx := r.Context()

		// Session must exist and not be revoked: this is what makes admin "logout" immediate.
		var live bool
		if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM sessions WHERE id=$1 AND subject_type=$2 AND subject_id=$3 AND revoked_at IS NULL AND expires_at > now())`,
			c.SID, role, id).Scan(&live); err != nil {
			return err
		}
		if !live {
			return errUnauth("session ended, please login again")
		}

		var status string
		switch role {
		case "user":
			err = s.db.QueryRow(ctx, `UPDATE users SET last_seen_at=now() WHERE id=$1 RETURNING status`, id).Scan(&status)
			if err == nil && status == "blocked" {
				return errForbidden("your account has been blocked. contact support")
			}
		case "partner":
			var dues bool
			err = s.db.QueryRow(ctx, `SELECT status, blocked_for_dues FROM partners WHERE id=$1`, id).Scan(&status, &dues)
			if err == nil && status == "blocked" && !(dues && allowDues) {
				if dues {
					return errForbidden(duesBlockReason)
				}
				return errForbidden("your partner account has been blocked. contact support")
			}
		case "rider":
			err = s.db.QueryRow(ctx, `UPDATE riders SET last_seen_at=now() WHERE id=$1 RETURNING status`, id).Scan(&status)
			if err == nil && status == "blocked" {
				return errForbidden("your rider account has been blocked. contact support")
			}
		case "admin":
			err = s.db.QueryRow(ctx, `SELECT status, role FROM admins WHERE id=$1`, id).Scan(&status, &p.AdminRole)
			if err == nil && status == "blocked" {
				return errForbidden("admin account disabled")
			}
		}
		if err != nil {
			return errUnauth("account not found")
		}
		p.Status = status
		return fn(w, r.WithContext(context.WithValue(ctx, principalKey, p)))
	})
}

// adminRoles restricts an admin route to specific admin roles (super always allowed).
func adminRoles(fn handler, roles ...string) handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		p := principal(r)
		if p.AdminRole != "super" && !slices.Contains(roles, p.AdminRole) {
			return errForbidden("you don't have permission for this action")
		}
		return fn(w, r)
	}
}

// approvedPartner restricts to partners an admin has approved.
func approvedPartner(fn handler) handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		if principal(r).Status != "approved" {
			return errForbidden("your account is awaiting approval")
		}
		return fn(w, r)
	}
}
