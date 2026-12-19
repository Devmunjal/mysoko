// Package payments wraps the Razorpay Payment Links API.
// Payment Links open in a browser tab, so they work from Expo Go, a dev build and the partner website alike.
package payments

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

type Razorpay struct {
	KeyID, KeySecret, WebhookSecret string
	HTTP                            *http.Client
}

type LinkRequest struct {
	AmountPaise int
	ReferenceID string
	Description string
	Phone       string
	CallbackURL string
	ExpireIn    time.Duration
}

type Link struct {
	ID       string `json:"id"`
	ShortURL string `json:"short_url"`
	Status   string `json:"status"` // created | partially_paid | paid | expired | cancelled
	Payments []struct {
		PaymentID string `json:"payment_id"`
		Status    string `json:"status"`
	} `json:"payments"`
}

func (r *Razorpay) do(ctx context.Context, method, path string, body any, out any) error {
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, "https://api.razorpay.com/v1"+path, rd)
	if err != nil {
		return err
	}
	req.SetBasicAuth(r.KeyID, r.KeySecret)
	req.Header.Set("Content-Type", "application/json")
	resp, err := r.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("razorpay %s %s: %d %s", method, path, resp.StatusCode, string(data))
	}
	return json.Unmarshal(data, out)
}

func (r *Razorpay) CreateLink(ctx context.Context, in LinkRequest) (*Link, error) {
	body := map[string]any{
		"amount":          in.AmountPaise,
		"currency":        "INR",
		"accept_partial":  false,
		"reference_id":    in.ReferenceID,
		"description":     in.Description,
		"customer":        map[string]any{"contact": "+91" + in.Phone},
		"notify":          map[string]any{"sms": false, "email": false},
		"reminder_enable": false,
		"callback_url":    in.CallbackURL,
		"callback_method": "get",
	}
	if in.ExpireIn > 0 {
		body["expire_by"] = time.Now().Add(in.ExpireIn).Unix()
	}
	var l Link
	return &l, r.do(ctx, http.MethodPost, "/payment_links", body, &l)
}

func (r *Razorpay) GetLink(ctx context.Context, id string) (*Link, error) {
	var l Link
	return &l, r.do(ctx, http.MethodGet, "/payment_links/"+id, nil, &l)
}

// VerifyWebhook checks X-Razorpay-Signature = hex(HMAC_SHA256(body, webhookSecret)).
func (r *Razorpay) VerifyWebhook(body []byte, signature string) bool {
	if r.WebhookSecret == "" || signature == "" {
		return false
	}
	m := hmac.New(sha256.New, []byte(r.WebhookSecret))
	m.Write(body)
	return hmac.Equal([]byte(hex.EncodeToString(m.Sum(nil))), []byte(signature))
}

type Refund struct {
	ID     string `json:"id"`
	Status string `json:"status"` // pending | processed | failed
}

// Refund returns money to the customer's original payment method (amount in paise).
func (r *Razorpay) Refund(ctx context.Context, paymentID string, amountPaise int, receipt string) (*Refund, error) {
	var rf Refund
	return &rf, r.do(ctx, http.MethodPost, "/payments/"+paymentID+"/refund",
		map[string]any{"amount": amountPaise, "speed": "normal", "receipt": receipt}, &rf)
}
