package auth

import (
	"testing"
	"time"
)

func TestNormalizePhone(t *testing.T) {
	for in, want := range map[string]string{"+91 98765 43210": "9876543210", "09876543210": "9876543210", "9876543210": "9876543210"} {
		if got, err := NormalizePhone(in); err != nil || got != want {
			t.Errorf("%q → %q, %v", in, got, err)
		}
	}
	for _, bad := range []string{"12345", "1234567890", "98765432101234"} {
		if _, err := NormalizePhone(bad); err == nil {
			t.Errorf("%q should be rejected", bad)
		}
	}
}

func TestTokenRoleAndTamper(t *testing.T) {
	tk := &Tokens{Secret: []byte("0123456789abcdef0123456789abcdef"), AccessTTL: time.Minute}
	s, _, err := tk.IssueAccess("partner", 7, "sid1")
	if err != nil {
		t.Fatal(err)
	}
	c, err := tk.ParseAccess(s)
	if err != nil || c.Role != "partner" || c.Subject != "7" || c.SID != "sid1" {
		t.Fatalf("parse: %+v %v", c, err)
	}
	other := &Tokens{Secret: []byte("another-secret-another-secret-xx"), AccessTTL: time.Minute}
	if _, err := other.ParseAccess(s); err == nil {
		t.Fatal("token signed with a different secret accepted")
	}
}
