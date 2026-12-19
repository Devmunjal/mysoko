package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env            string
	Addr           string
	DatabaseURL    string
	JWTSecret      []byte
	AccessTTL      time.Duration
	RefreshTTL     time.Duration
	AllowedOrigins []string
	PublicBaseURL  string
	UploadDir      string
	MaxUploadBytes int64

	AdminEmail    string
	AdminPassword string

	// OTP
	OTPTTL         time.Duration
	OTPMaxAttempts int
	DevOTP         string // when set AND Env != production, this code is always accepted (testing only)

	SMSProvider string // "log" (dev) or "msg91"
	MSG91Key    string
	MSG91Tmpl   string

	Seed bool

	// Payments (Razorpay)
	RazorpayKeyID         string
	RazorpayKeySecret     string
	RazorpayWebhookSecret string
	PaymentsMock          bool   // dev only: fake gateway page instead of Razorpay
	PartnerWebURL         string // where partner website users return after paying
}

func env(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) int {
	if v := os.Getenv(k); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

func Load() (*Config, error) {
	c := &Config{
		Env:            env("APP_ENV", "development"),
		Addr:           env("ADDR", ":8080"),
		DatabaseURL:    env("DATABASE_URL", "postgres://mysoko:mysoko@localhost:5432/mysoko?sslmode=disable"),
		JWTSecret:      []byte(env("JWT_SECRET", "")),
		AccessTTL:      time.Duration(envInt("ACCESS_TTL_MIN", 30)) * time.Minute,
		RefreshTTL:     time.Duration(envInt("REFRESH_TTL_DAYS", 30)) * 24 * time.Hour,
		PublicBaseURL:  strings.TrimRight(env("PUBLIC_BASE_URL", "http://localhost:8080"), "/"),
		UploadDir:      env("UPLOAD_DIR", "./uploads"),
		MaxUploadBytes: int64(envInt("MAX_UPLOAD_MB", 5)) << 20,
		AdminEmail:     env("ADMIN_EMAIL", "admin@mysoko.local"),
		AdminPassword:  env("ADMIN_PASSWORD", ""),
		OTPTTL:         time.Duration(envInt("OTP_TTL_MIN", 5)) * time.Minute,
		OTPMaxAttempts: envInt("OTP_MAX_ATTEMPTS", 5),
		DevOTP:         env("DEV_OTP", ""),
		SMSProvider:    env("SMS_PROVIDER", "log"),
		MSG91Key:       env("MSG91_AUTH_KEY", ""),
		MSG91Tmpl:      env("MSG91_TEMPLATE_ID", ""),
		Seed:           env("SEED_DEMO", "true") == "true",

		RazorpayKeyID:         env("RAZORPAY_KEY_ID", ""),
		RazorpayKeySecret:     env("RAZORPAY_KEY_SECRET", ""),
		RazorpayWebhookSecret: env("RAZORPAY_WEBHOOK_SECRET", ""),
		PaymentsMock:          env("PAYMENTS_MOCK", "false") == "true",
		PartnerWebURL:         strings.TrimRight(env("PARTNER_WEB_URL", "http://localhost:5174"), "/"),
	}
	for _, o := range strings.Split(env("ALLOWED_ORIGINS", "http://localhost:5173"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.AllowedOrigins = append(c.AllowedOrigins, o)
		}
	}
	if c.IsProd() {
		if len(c.JWTSecret) < 32 {
			return nil, errors.New("JWT_SECRET must be at least 32 characters in production")
		}
		if c.DevOTP != "" {
			return nil, errors.New("DEV_OTP must not be set in production")
		}
		if c.PaymentsMock {
			return nil, errors.New("PAYMENTS_MOCK must not be enabled in production")
		}
		if c.RazorpayKeyID != "" && c.RazorpayWebhookSecret == "" {
			return nil, errors.New("RAZORPAY_WEBHOOK_SECRET is required when Razorpay is configured")
		}
		if c.SMSProvider == "log" {
			return nil, errors.New("SMS_PROVIDER=log is not allowed in production")
		}
		if len(c.AdminPassword) > 0 && len(c.AdminPassword) < 12 {
			return nil, errors.New("ADMIN_PASSWORD must be at least 12 characters in production")
		}
	} else if len(c.JWTSecret) == 0 {
		c.JWTSecret = []byte("dev-only-insecure-secret-change-me-please-32+")
	}
	if c.AdminPassword == "" && !c.IsProd() {
		c.AdminPassword = "Admin@12345"
	}
	return c, nil
}

func (c *Config) IsProd() bool { return c.Env == "production" }

// PaymentsEnabled reports whether online payment can be offered at all.
func (c *Config) PaymentsEnabled() bool {
	return c.PaymentsMock || (c.RazorpayKeyID != "" && c.RazorpayKeySecret != "")
}
