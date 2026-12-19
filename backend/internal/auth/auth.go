package auth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Claims carried in the short-lived access token.
type Claims struct {
	Role string `json:"role"` // user | partner | admin
	SID  string `json:"sid"`  // session id, checked against DB on every request
	jwt.RegisteredClaims
}

type Tokens struct {
	Secret    []byte
	AccessTTL time.Duration
}

const issuer = "mysoko"

func (t *Tokens) IssueAccess(role string, subjectID int64, sid string) (string, time.Time, error) {
	exp := time.Now().Add(t.AccessTTL)
	c := Claims{
		Role: role,
		SID:  sid,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    issuer,
			Subject:   fmt.Sprint(subjectID),
			Audience:  jwt.ClaimStrings{role},
			IssuedAt:  jwt.NewNumericDate(time.Now()),
			ExpiresAt: jwt.NewNumericDate(exp),
		},
	}
	s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(t.Secret)
	return s, exp, err
}

func (t *Tokens) ParseAccess(tok string) (*Claims, error) {
	c := &Claims{}
	_, err := jwt.ParseWithClaims(tok, c, func(*jwt.Token) (any, error) { return t.Secret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer(issuer), jwt.WithExpirationRequired())
	if err != nil {
		return nil, err
	}
	return c, nil
}

// RandomToken returns n random bytes, url-safe base64.
func RandomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func SHA256(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func ConstEq(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

// NewOTP returns a 6 digit numeric code from crypto/rand.
func NewOTP() string {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		panic(err)
	}
	return fmt.Sprintf("%06d", n.Int64())
}

// HashOTP binds the code to phone+app with a server pepper so DB leaks don't reveal codes.
func HashOTP(pepper []byte, phone, app, code string) string {
	return SHA256(string(pepper) + "|" + app + "|" + phone + "|" + code)
}

// NormalizePhone accepts Indian mobile numbers in common formats and returns 10 digits.
func NormalizePhone(p string) (string, error) {
	var b strings.Builder
	for _, r := range p {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	d := b.String()
	if len(d) == 12 && strings.HasPrefix(d, "91") {
		d = d[2:]
	} else if len(d) == 11 && strings.HasPrefix(d, "0") {
		d = d[1:]
	}
	if len(d) != 10 || d[0] < '6' {
		return "", errors.New("enter a valid 10-digit mobile number")
	}
	return d, nil
}

// SMSSender delivers OTPs. Swap the implementation for your SMS provider.
type SMSSender interface {
	SendOTP(ctx context.Context, phone, code string) error
}

type LogSender struct{}

func (LogSender) SendOTP(_ context.Context, phone, code string) error {
	slog.Warn("DEV OTP (SMS_PROVIDER=log, never use in production)", "phone", phone, "code", code)
	return nil
}

// MSG91Sender sends OTP via MSG91's flow API (DLT template required in India).
type MSG91Sender struct {
	AuthKey    string
	TemplateID string
	Client     *http.Client
}

func (m MSG91Sender) SendOTP(ctx context.Context, phone, code string) error {
	body, _ := json.Marshal(map[string]any{
		"template_id": m.TemplateID,
		"recipients":  []map[string]string{{"mobiles": "91" + phone, "otp": code}},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://control.msg91.com/api/v5/flow", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("authkey", m.AuthKey)
	req.Header.Set("content-type", "application/json")
	resp, err := m.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("msg91 status %d", resp.StatusCode)
	}
	return nil
}

// RandomHex returns n random bytes as hex.
func RandomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
