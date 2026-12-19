package payments

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
)

func TestVerifyWebhook(t *testing.T) {
	r := &Razorpay{WebhookSecret: "whsec"}
	body := []byte(`{"event":"payment_link.paid"}`)
	m := hmac.New(sha256.New, []byte("whsec"))
	m.Write(body)
	good := hex.EncodeToString(m.Sum(nil))
	if !r.VerifyWebhook(body, good) {
		t.Fatal("valid signature rejected")
	}
	if r.VerifyWebhook([]byte(`{"event":"payment_link.paid","x":1}`), good) {
		t.Fatal("tampered body accepted")
	}
	if r.VerifyWebhook(body, "") || (&Razorpay{}).VerifyWebhook(body, good) {
		t.Fatal("missing signature/secret accepted")
	}
}
