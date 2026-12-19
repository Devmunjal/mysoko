#!/usr/bin/env bash
# End-to-end smoke test. Needs a running API with DEV_OTP=123456 and seeded demo data.
# Usage: API=http://localhost:8080 ADMIN_PASSWORD=... ./scripts/smoke.sh
set -euo pipefail
API=${API:-http://localhost:8080}/api/v1
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@mysoko.local}
ADMIN_PASSWORD=${ADMIN_PASSWORD:-Admin@12345}
PHONE=${PHONE:-98765$(( RANDOM % 90000 + 10000 ))}
j() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
pass() { echo "✓ $1"; }
fail() { echo "✗ $1"; exit 1; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# Cash on delivery is off in the product for now; the tests use it, so switch it on and restore the setting at the end.
AT0=$(curl -sf -X POST $API/admin/auth/login -H 'content-type: application/json' -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" | j 'd["tokens"]["accessToken"]')
setcod() { curl -sf $API/admin/config/user -H "Authorization: Bearer $AT0" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['features']['cod']=$1; print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/user -H "Authorization: Bearer $AT0" -H 'content-type: application/json' --data-binary @- >/dev/null; }
COD_BEFORE=$(curl -sf $API/config/user | j 'd["config"]["features"].get("cod", False)')
setcod True; trap 'setcod $COD_BEFORE' EXIT

curl -sf -X POST $API/auth/otp/send -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"app\":\"user\"}" >/dev/null && pass "user OTP sent"
UT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"app\":\"user\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
pass "user logged in"
AUTH=(-H "Authorization: Bearer $UT" -H 'content-type: application/json')
ADDR=$(curl -sf -X POST $API/user/addresses "${AUTH[@]}" -d '{"label":"Home","line1":"12 Civil Lines","city":"Etawah","pincode":"206001"}' | j 'd["id"]')
pass "address $ADDR"
[ "$(code -X POST $API/user/coupons/validate "${AUTH[@]}" -d '{"code":"soko50","partner_id":1,"subtotal_paise":17800}')" = 400 ] && pass "SOKO50 needs a ₹199+ cart" || fail "SOKO50 needs a ₹199+ cart"
CV=$(curl -sf -X POST $API/user/coupons/validate "${AUTH[@]}" -d '{"code":"soko50","partner_id":1,"subtotal_paise":26700}' | j 'd["discount_paise"]')
[ "$CV" = "5000" ] && pass "coupon SOKO50 = flat ₹50 off" || fail "coupon discount $CV"
ORDER=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "{\"partner_id\":1,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":1,\"qty\":3}],\"coupon_code\":\"SOKO50\",\"payment_method\":\"cod\"}")
OID=$(echo "$ORDER" | j 'd["id"]'); TOTAL=$(echo "$ORDER" | j 'd["total_paise"]')
[ "$TOTAL" = "23035" ] && pass "order $OID total ₹230.35 (267 + 5% GST, ₹200+ so no delivery/platform fee, − 50 coupon)" || fail "order total $TOTAL"
SMALL=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "{\"partner_id\":1,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":1,\"qty\":1}],\"payment_method\":\"cod\"}")
[ "$(echo "$SMALL" | j 'str(d["delivery_paise"])+"/"+str(d["platform_fee_paise"])+"/"+str(d["gst_paise"])+"/"+str(d["total_paise"])')" = "3000/500/445/12845" ] && pass "under-₹200 cart pays ₹30 delivery + ₹5 platform + 5% GST" || fail "small cart fees"
curl -sf -X POST $API/user/orders/$(echo "$SMALL" | j 'd["id"]')/cancel "${AUTH[@]}" >/dev/null
BODY="{\"partner_id\":1,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":5,\"qty\":1}]}"
RC=$(code -X POST $API/user/orders "${AUTH[@]}" -d "$BODY")
[ "$RC" = 400 ] && pass "item from another store rejected" || fail "cross-store item returned $RC"

PT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000001","app":"partner","code":"123456"}' | j 'd["tokens"]["accessToken"]')
PAUTH=(-H "Authorization: Bearer $PT" -H 'content-type: application/json')
[ "$(code $API/user/me -H "Authorization: Bearer $PT")" = 401 ] && pass "partner token can't call user API" || fail "partner token can't call user API"
for s in accepted preparing ready out_for_delivery; do
  curl -sf -X POST $API/partner/orders/$OID/status "${PAUTH[@]}" -d "{\"status\":\"$s\",\"rider_name\":\"Ravi\"}" >/dev/null
done
pass "partner moved order to out_for_delivery"
curl -sf -X POST $API/partner/orders/$OID/location "${PAUTH[@]}" -d '{"lat":26.78,"lng":79.02}' >/dev/null && pass "rider location pushed"
LAT=$(curl -sf $API/user/orders/$OID "${AUTH[@]}" | j 'd["rider_lat"]')
[ "$LAT" = "26.78" ] && pass "user sees live location" || fail "user sees live location"
[ "$(code -X POST $API/partner/orders/$OID/status "${PAUTH[@]}" -d '{"status":"placed"}')" = 400 ] && pass "illegal status transition rejected" || fail "illegal status transition rejected"

TK=$(curl -sf -X POST $API/user/support/tickets "${AUTH[@]}" -d "{\"subject\":\"Late order\",\"message\":\"Khana late hai\",\"order_id\":$OID}" | j 'd["id"]')
pass "support ticket $TK"

AT=$(curl -sf -X POST $API/admin/auth/login -H 'content-type: application/json' -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" | j 'd["tokens"]["accessToken"]')
AAUTH=(-H "Authorization: Bearer $AT" -H 'content-type: application/json')
pass "admin logged in"
curl -sf -X POST $API/admin/tickets/$TK/messages "${AAUTH[@]}" -d '{"body":"Sorry! Rider 5 min mein pahunch raha hai."}' >/dev/null
curl -sf -X POST $API/admin/tickets/$TK/status "${AAUTH[@]}" -d '{"status":"resolved"}' >/dev/null && pass "admin replied + resolved ticket"
CN=$RANDOM
CC=$(curl -sf -X POST $API/admin/r/coupons "${AAUTH[@]}" -d "{\"code\":\"diwali $CN\",\"title\":\"Diwali\",\"discount_type\":\"flat\",\"value\":10000,\"min_order_paise\":30000}" | j 'd["code"]')
[ "$CC" = "DIWALI$CN" ] && pass "admin launched coupon DIWALI$CN" || fail "admin launched coupon DIWALI\$CN"
curl -sf $API/admin/config/user "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['theme']['primary']='#7B2CBF'; print(json.dumps(c))" > /tmp/mysoko-cfg.json
curl -sf -X PUT $API/admin/config/user "${AAUTH[@]}" --data-binary @/tmp/mysoko-cfg.json >/dev/null
[ "$(curl -sf $API/config/user | j 'd["config"]["theme"]["primary"]')" = "#7B2CBF" ] && pass "admin changed app theme live" || fail "admin changed app theme live"
curl -sf $API/admin/config/user "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['theme']['primary']='#FF6B35'; print(json.dumps(c))" > /tmp/mysoko-cfg.json
curl -sf -X PUT $API/admin/config/user "${AAUTH[@]}" --data-binary @/tmp/mysoko-cfg.json >/dev/null; rm -f /tmp/mysoko-cfg.json

UID_=$(curl -sf $API/user/me "${AUTH[@]}" | j 'd["id"]')
curl -sf -X POST $API/admin/users/$UID_/block "${AAUTH[@]}" -d '{"reason":"abuse"}' >/dev/null && pass "admin blocked user $UID_"
[ "$(code $API/user/me "${AUTH[@]}")" = 401 ] && pass "blocked user's existing token now rejected" || fail "blocked user's existing token now rejected"
BODY="{\"phone\":\"$PHONE\",\"app\":\"user\"}"
RC=$(code -X POST $API/auth/otp/send -H 'content-type: application/json' -d "$BODY")
[ "$RC" = 403 ] && pass "blocked user can't request OTP" || fail "blocked OTP returned $RC"
curl -sf -X POST $API/admin/users/$UID_/unblock "${AAUTH[@]}" >/dev/null && pass "admin unblocked user"
curl -sf -X POST $API/admin/partners/1/logout "${AAUTH[@]}" >/dev/null
[ "$(code $API/partner/me "${PAUTH[@]}")" = 401 ] && pass "admin force-logged-out partner" || fail "admin force-logged-out partner"

# ---- online payment (needs PAYMENTS_MOCK=true) ----
if [ "$(curl -sf $API/config/user | j 'd["paymentsEnabled"]')" = "True" ]; then
  # blocking revoked the user's sessions, so log in again
  UT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"app\":\"user\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
  AUTH=(-H "Authorization: Bearer $UT" -H 'content-type: application/json')
  BODY="{\"partner_id\":2,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":5,\"qty\":2}],\"payment_method\":\"online\"}"
  OO=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "$BODY")
  OOID=$(echo "$OO" | j 'd["id"]'); PURL=$(echo "$OO" | j 'd["payment"]["url"]'); PID=$(echo "$OO" | j 'd["payment"]["id"]')
  [ "$(echo "$OO" | j 'd["status"]')" = "payment_pending" ] && pass "online order $OOID waits for payment" || fail "online order \$OOID waits for payment"
  PT2=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000002","app":"partner","code":"123456"}' | j 'd["tokens"]["accessToken"]')
  N=$(curl -sf "$API/partner/orders?status=all" -H "Authorization: Bearer $PT2" | python3 -c "import sys,json; print(sum(1 for o in json.load(sys.stdin) if o['id']==$OOID))")
  [ "$N" = "0" ] && pass "kitchen can't see unpaid order" || fail "kitchen can't see unpaid order"
  curl -s -o /dev/null -X POST "$PURL" -d action=pay
  ST=$(curl -sf $API/user/payments/$PID "${AUTH[@]}" | j 'd["status"]')
  [ "$ST" = "paid" ] && pass "payment confirmed" || fail "payment status $ST"
  [ "$(curl -sf $API/user/orders/$OOID "${AUTH[@]}" | j 'd["status"]+"/"+d["payment_status"]')" = "placed/paid" ] && pass "order placed after payment" || fail "order placed after payment"
  [ "$(code -X POST "$PURL" -d action=pay)" = 303 ] && [ "$(curl -sf $API/user/orders/$OOID "${AUTH[@]}" | j 'len(d["events"])')" = "2" ] && pass "duplicate payment callback is idempotent" || fail "duplicate payment callback is idempotent"
  [ "$(code "${PURL%%t=*}t=forged")" = 403 ] && pass "forged checkout link rejected" || fail "forged checkout link rejected"
  # dues: overdue partner gets blocked, can log in only to pay, payment unblocks
  docker compose -f "$(dirname "$0")/../../docker-compose.yml" exec -T db psql -qU mysoko -c "UPDATE partners SET billing_plan='pro', paid_until=CURRENT_DATE-10 WHERE id=3" >/dev/null
  NB=$(curl -sf -X POST $API/admin/billing/run "${AAUTH[@]}" | j 'd["blocked"]')
  [ "$NB" -ge 1 ] && pass "auto-block blocked $NB overdue partner(s)" || fail "auto-block blocked \$NB overdue partner(s)"
  V=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000003","app":"partner","code":"123456"}')
  [ "$(echo "$V" | j 'd["duesBlocked"]')" = "True" ] && pass "dues-blocked partner can still log in" || fail "dues-blocked partner can still log in"
  PT3=$(echo "$V" | j 'd["tokens"]["accessToken"]')
  [ "$(code $API/partner/orders -H "Authorization: Bearer $PT3")" = 403 ] && pass "…but can't take orders" || fail "…but can't take orders"
  FP=$(curl -sf -X POST $API/partner/billing/pay -H "Authorization: Bearer $PT3" -H 'content-type: application/json' -d '{"months":1,"return_to":"app"}')
  curl -s -o /dev/null -X POST "$(echo "$FP" | j 'd["url"]')" -d action=pay
  [ "$(code $API/partner/orders -H "Authorization: Bearer $PT3")" = 200 ] && pass "paying the fee unblocked the partner" || fail "paying the fee unblocked the partner"
  [ "$(curl -sf $API/partner/billing -H "Authorization: Bearer $PT3" | j 'd["daysLeft"]>=28')" = "True" ] && pass "paid_until extended by a month" || fail "paid_until extended by a month"
  curl -sf -X POST $API/admin/partners/3/payments "${AAUTH[@]}" -d '{"months":2,"method":"cash","note":"collected at shop"}' >/dev/null && pass "admin recorded cash payment"
fi

# ---- partner plans: Standard (15%) vs Pro (₹2,500/month + 10%, 200+ orders) ----
PSQL=(docker compose -f "$(dirname "$0")/../../docker-compose.yml" exec -T db psql -qtAU mysoko -c)
"${PSQL[@]}" "DELETE FROM partner_payments WHERE partner_id=4; UPDATE partners SET billing_plan='standard', commission_pct=15, plan_changed_at=NULL, blocked_for_dues=false, status='approved' WHERE id IN (3,4,6)" >/dev/null
UT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"app\":\"user\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
AUTH=(-H "Authorization: Bearer $UT" -H 'content-type: application/json')
PT4=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000004","app":"partner","code":"123456"}' | j 'd["tokens"]["accessToken"]')
P4=(-H "Authorization: Bearer $PT4" -H 'content-type: application/json')
[ "$(curl -sf $API/partner/plan "${P4[@]}" | j 'd["plan"]+"/"+str(float(d["commissionPct"]))')" = "standard/15.0" ] && pass "partners start on Standard (15%)" || fail "default plan"
[ "$(code -X POST $API/partner/plan "${P4[@]}" -d '{"plan":"pro"}')" = 400 ] && pass "Pro needs 200+ orders last month" || fail "Pro needs 200+ orders last month"
[ "$(code -X POST $API/partner/billing/pay "${P4[@]}" -d '{"months":1}')" = 400 ] && pass "Standard partner has no monthly fee to pay" || fail "Standard partner has no monthly fee to pay"
MI=$(curl -sf $API/partners/4 | j '[m["id"] for m in d["menu"] if m["available"]][0]')
deliver4() { # places + delivers an order at partner 4, prints "subtotal commission_pct"
  local O ID; O=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "{\"partner_id\":4,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":$MI,\"qty\":3}]}")
  ID=$(echo "$O" | j 'd["id"]')
  for s in accepted preparing ready out_for_delivery delivered; do curl -sf -X POST $API/partner/orders/$ID/status "${P4[@]}" -d "{\"status\":\"$s\"}" >/dev/null; done
  echo "$(echo "$O" | j 'd["subtotal_paise"]') $("${PSQL[@]}" "SELECT commission_pct FROM orders WHERE id=$ID")"
}
BEFORE=$(curl -sf $API/partner/plan "${P4[@]}" | j 'd["thisMonth"]["commissionPaise"]')
read SUB PCT <<< "$(deliver4)"
AFTER=$(curl -sf $API/partner/plan "${P4[@]}" | j 'd["thisMonth"]["commissionPaise"]')
[ "$PCT" = "15.00" ] && [ $((AFTER - BEFORE)) = "$(python3 -c "print(round($SUB*0.15))")" ] && pass "15% commission on a Standard order (Rs $((SUB/100)) -> Rs $(((AFTER-BEFORE)/100)))" || fail "standard commission $PCT ${BEFORE}->${AFTER} on ${SUB}"
[ "$(curl -sf $API/admin/commissions "${AAUTH[@]}" | j '[p["commission_paise"] for p in d["items"] if p["id"]==4][0]')" = "$AFTER" ] && pass "admin commission report matches" || fail "admin commission report"
curl -sf -X POST $API/admin/partners/4/plan "${AAUTH[@]}" -d '{"plan":"pro"}' >/dev/null && pass "admin granted Pro to a launch partner"
[ "$(curl -sf $API/partner/plan "${P4[@]}" | j 'd["plan"]+"/"+str(d["proPaid"])+"/"+str(float(d["effectivePct"]))')" = "pro/False/15.0" ] && pass "unpaid Pro still pays 15% (no block)" || fail "unpaid pro"
read SUB PCT <<< "$(deliver4)"
[ "$PCT" = "15.00" ] && pass "order before the Pro fee is paid snapshots 15%" || fail "order before the Pro fee is paid snapshots 15%"
if [ "$(curl -sf $API/config/user | j 'd["paymentsEnabled"]')" = "True" ]; then
  FP=$(curl -sf -X POST $API/partner/billing/pay "${P4[@]}" -d '{"months":1,"return_to":"app"}')
  curl -s -o /dev/null -X POST "$(echo "$FP" | j 'd["url"]')" -d action=pay
  [ "$(curl -sf $API/partner/plan "${P4[@]}" | j 'str(d["proPaid"])+"/"+str(float(d["effectivePct"]))')" = "True/10.0" ] && pass "Pro fee ₹2,500 paid → 10% rate active" || fail "pro paid"
  read SUB PCT <<< "$(deliver4)"
  [ "$PCT" = "10.00" ] && pass "Pro order snapshots 10%" || fail "pro order pct $PCT"
fi
[ "$(code -X POST $API/partner/plan "${P4[@]}" -d '{"plan":"standard"}')" = 409 ] && pass "plan switch limited to once per 30 days" || fail "plan switch limited to once per 30 days"
curl -sf -X POST $API/admin/partners/4/plan "${AAUTH[@]}" -d '{"plan":"standard"}' >/dev/null && pass "admin moved partner back to Standard"
[ "$(curl -sf $API/partner/plan "${P4[@]}" | j 'str(float(d["commissionPct"]))')" = "15.0" ] && pass "Standard rate restored" || fail "Standard rate restored"

# ---- referrals + targeted coupons ----
REFCODE=$(curl -sf $API/user/referral "${AUTH[@]}" | j 'd["code"]')
[ "$(curl -sf $API/user/referral "${AUTH[@]}" | j 'd["me"]["canApply"]')" = "False" ] && pass "existing customer ($REFCODE) can't enter a referral code" || fail "existing customer (\$REFCODE) can't enter a referral code"
BPHONE=95$(( RANDOM % 9000 + 1000 ))$(( RANDOM % 9000 + 1000 ))
BT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$BPHONE\",\"app\":\"user\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
BA=(-H "Authorization: Bearer $BT" -H 'content-type: application/json')
[ "$(code -X POST $API/user/referral/apply "${BA[@]}" -d '{"code":"NOPE99"}')" = 400 ] && pass "unknown referral code rejected" || fail "unknown referral code rejected"
curl -sf -X POST $API/user/referral/apply "${BA[@]}" -d "{\"code\":\"$REFCODE\"}" >/dev/null && pass "new customer applied friend's code"
[ "$(code -X POST $API/user/referral/apply "${BA[@]}" -d '{"code":"'"$REFCODE"'"}')" = 400 ] && pass "referral code can be used only once" || fail "referral code can be used only once"
BADDR=$(curl -sf -X POST $API/user/addresses "${BA[@]}" -d '{"label":"Home","line1":"5 Civil Lines","city":"Etawah"}' | j 'd["id"]')
BO=$(curl -sf -X POST $API/user/orders "${BA[@]}" -d "{\"partner_id\":1,\"address_id\":$BADDR,\"items\":[{\"menu_item_id\":1,\"qty\":1}],\"payment_method\":\"cod\"}" | j 'd["id"]')
P1T=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000001","app":"partner","code":"123456"}' | j 'd["tokens"]["accessToken"]')
for s in accepted preparing ready out_for_delivery delivered; do curl -sf -X POST $API/partner/orders/$BO/status -H "Authorization: Bearer $P1T" -H 'content-type: application/json' -d "{\"status\":\"$s\"}" >/dev/null; done
[ "$(curl -sf $API/user/referral "${AUTH[@]}" | j 'str(len(d["me"]["rewards"]))+"/"+str(d["me"]["friends"][0]["rewarded"])')" = "1/True" ] && pass "friend's first delivery → referrer got a ₹30 coupon" || fail "referrer reward"
BREF=$(curl -sf $API/user/offers "${BA[@]}" | j '[o["code"] for o in d if o["code"].startswith("REF")][0]')
[ "$(curl -sf -X POST $API/user/coupons/validate "${BA[@]}" -d '{"code":"'"$BREF"'","partner_id":1,"subtotal_paise":20000}' | j 'd["discount_paise"]')" = "3000" ] && pass "friend's reward coupon $BREF works for them" || fail "friend's reward coupon \$BREF works for them"
[ "$(code -X POST $API/user/coupons/validate "${AUTH[@]}" -d '{"code":"'"$BREF"'","partner_id":1,"subtotal_paise":20000}')" = 400 ] && pass "…and only for them" || fail "…and only for them"
VIP="VIP$RANDOM"
curl -sf -X POST $API/admin/r/coupons "${AAUTH[@]}" -d "{\"code\":\"$VIP\",\"title\":\"VIP\",\"discount_type\":\"flat\",\"value\":4000,\"audience_phones\":\"+91 $BPHONE, 9999999999\"}" >/dev/null
[ "$(code -X POST $API/user/coupons/validate "${AUTH[@]}" -d '{"code":"'"$VIP"'","partner_id":1,"subtotal_paise":20000}')" = 400 ] && pass "targeted coupon refused for other customers" || fail "targeted coupon refused for other customers"
[ "$(curl -sf -X POST $API/user/coupons/validate "${BA[@]}" -d '{"code":"'"$VIP"'","partner_id":1,"subtotal_paise":20000}' | j 'd["discount_paise"]')" = "4000" ] && pass "targeted coupon works for the listed phone (+91 prefix cleaned)" || fail "targeted coupon works for the listed phone (+91 prefix cleaned)"
[ "$(curl -sf $API/offers | j "sum(1 for o in d if o['code']=='$VIP')")" = "0" ] && pass "targeted coupon hidden from public offers" || fail "targeted coupon hidden from public offers"
WB="WINBACK$RANDOM"
curl -sf -X POST $API/admin/r/coupons "${AAUTH[@]}" -d "{\"code\":\"$WB\",\"title\":\"Miss you\",\"discount_type\":\"flat\",\"value\":2000,\"inactive_days\":30}" >/dev/null
[ "$(code -X POST $API/user/coupons/validate "${AUTH[@]}" -d '{"code":"'"$WB"'","partner_id":1,"subtotal_paise":20000}')" = 400 ] && pass "win-back coupon refused for a customer who ordered recently" || fail "win-back coupon refused for a customer who ordered recently"

# ---- riders (delivery partners) ----
[ "$(code $API/config/rider)" = 200 ] && pass "rider app config served" || fail "rider app config served"
RPHONE=97$(( RANDOM % 9000 + 1000 ))$(( RANDOM % 9000 + 1000 ))
curl -sf -X POST $API/auth/otp/send -H 'content-type: application/json' -d "{\"phone\":\"$RPHONE\",\"app\":\"rider\"}" >/dev/null
RV=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$RPHONE\",\"app\":\"rider\",\"code\":\"123456\"}")
RT=$(echo "$RV" | j 'd["tokens"]["accessToken"]'); RA=(-H "Authorization: Bearer $RT" -H 'content-type: application/json')
RID=$(curl -sf $API/rider/me "${RA[@]}" | j 'd["id"]')
[ "$(echo "$RV" | j 'd["status"]')" = "pending" ] && pass "rider $RID signed up (pending)" || fail "rider \$RID signed up (pending)"
[ "$(code $API/rider/orders/available "${RA[@]}")" = 403 ] && pass "unapproved rider can't see orders" || fail "unapproved rider can't see orders"
[ "$(code $API/user/me "${RA[@]}")" = 401 ] && pass "rider token can't call user API" || fail "rider token can't call user API"
curl -sf -X PUT $API/rider/me "${RA[@]}" -d '{"name":"Ravi Kumar","city":"Etawah","vehicle":"bike","vehicle_no":"UP75 AB 1234"}' >/dev/null
curl -sf -X POST $API/admin/riders/$RID/approve "${AAUTH[@]}" >/dev/null && pass "admin approved rider"
[ "$(code -X POST $API/rider/orders/1/accept "${RA[@]}")" = 400 ] || true
curl -sf -X POST $API/rider/online "${RA[@]}" -d '{"online":true}' >/dev/null && pass "rider went online"
PT1=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d '{"phone":"9000000001","app":"partner","code":"123456"}' | j 'd["tokens"]["accessToken"]')
P1=(-H "Authorization: Bearer $PT1" -H 'content-type: application/json')
RO=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "{\"partner_id\":1,\"address_id\":$ADDR,\"items\":[{\"menu_item_id\":1,\"qty\":1}],\"payment_method\":\"cod\"}")
ROID=$(echo "$RO" | j 'd["id"]'); ROT=$(echo "$RO" | j 'd["total_paise"]')
curl -sf -X POST $API/partner/orders/$ROID/status "${P1[@]}" -d '{"status":"accepted"}' >/dev/null
AV=$(curl -sf $API/rider/orders/available "${RA[@]}")
[ "$(echo "$AV" | j '[o for o in d if o["id"]=='$ROID'][0]["drop"].get("line1","hidden")')" = "hidden" ] && pass "kitchen-accepted order visible to rider (exact address hidden)" || fail "kitchen-accepted order visible to rider (exact address hidden)"
curl -sf -X POST $API/rider/orders/$ROID/accept "${RA[@]}" >/dev/null && pass "rider accepted order $ROID"
[ "$(curl -sf $API/user/orders/$ROID "${AUTH[@]}" | j 'd["rider_name"]')" = "Ravi Kumar" ] && pass "customer sees rider name" || fail "customer sees rider name"
R2PHONE=96$(( RANDOM % 9000 + 1000 ))$(( RANDOM % 9000 + 1000 ))
R2T=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$R2PHONE\",\"app\":\"rider\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
R2ID=$(curl -sf $API/rider/me -H "Authorization: Bearer $R2T" | j 'd["id"]')
curl -sf -X POST $API/admin/riders/$R2ID/approve "${AAUTH[@]}" >/dev/null
curl -sf -X POST $API/rider/online -H "Authorization: Bearer $R2T" -H 'content-type: application/json' -d '{"online":true}' >/dev/null
[ "$(code -X POST $API/rider/orders/$ROID/accept -H "Authorization: Bearer $R2T")" = 409 ] && pass "second rider can't grab the same order" || fail "second rider can't grab the same order"
[ "$(code -X POST $API/rider/orders/$ROID/pickup "${RA[@]}")" = 400 ] && pass "pickup blocked until kitchen marks ready" || fail "pickup blocked until kitchen marks ready"
curl -sf -X POST $API/partner/orders/$ROID/status "${P1[@]}" -d '{"status":"preparing"}' >/dev/null
curl -sf -X POST $API/partner/orders/$ROID/status "${P1[@]}" -d '{"status":"ready"}' >/dev/null
[ "$(code -X POST $API/partner/orders/$ROID/status "${P1[@]}" -d '{"status":"out_for_delivery"}')" = 400 ] && pass "kitchen can't take over a rider's order" || fail "kitchen can't take over a rider's order"
[ "$(curl -sf -X POST $API/rider/orders/$ROID/pickup "${RA[@]}" | j 'd["status"]')" = "out_for_delivery" ] && pass "rider picked up" || fail "rider picked up"
curl -sf -X POST $API/rider/location "${RA[@]}" -d '{"lat":26.7801,"lng":79.0222,"battery":76}' >/dev/null
[ "$(curl -sf $API/user/orders/$ROID "${AUTH[@]}" | j 'd["rider_lat"]')" = "26.7801" ] && pass "rider location reaches customer tracking" || fail "rider location reaches customer tracking"
[ "$(curl -sf $API/admin/riders/live "${AAUTH[@]}" | j '[r["battery"] for r in d["riders"] if r["id"]=='$RID'][0]')" = "76" ] && pass "admin live map sees rider" || fail "admin live map sees rider"
curl -sf -X POST $API/rider/orders/$ROID/deliver "${RA[@]}" >/dev/null
[ "$(curl -sf $API/user/orders/$ROID "${AUTH[@]}" | j 'd["status"]+"/"+d["payment_status"]')" = "delivered/paid" ] && pass "rider delivered, COD marked paid" || fail "rider delivered, COD marked paid"
RP=$(curl -sf $API/rider/orders?status=done "${RA[@]}" | j '[o["rider_pay"] for o in d if o["id"]=='$ROID'][0]')
[ "$(echo "$RP" | python3 -c "import sys,ast; p=ast.literal_eval(sys.stdin.read()); print(p['basePaise']==2500 and p['distancePaise']==0 and p['peakPaise'] in (0,500) and p['totalPaise']==2500+p['peakPaise'])")" = "True" ] && pass "rider paid ₹25 base (+₹5 if peak), no pin → no distance pay" || fail "rider pay $RP"
E=$(curl -sf $API/rider/earnings "${RA[@]}")
[ "$(echo "$E" | j 'str(d["today"]["deliveries"])+"/"+str(d["cashInHandPaise"])')" = "1/$ROT" ] && pass "earnings: 1 delivery, cash in hand = order total" || fail "earnings: 1 delivery, cash in hand = order total"
# distance pay: a drop ~5 km away (≈6.5 km by road) pays 4 extra km × ₹6
FAR=$(curl -sf -X POST $API/user/addresses "${AUTH[@]}" -d '{"label":"Office","line1":"Far Colony","line2":"Far Colony","city":"Etawah","lat":26.8306,"lng":79.0158}' | j 'd["id"]')
FO=$(curl -sf -X POST $API/user/orders "${AUTH[@]}" -d "{\"partner_id\":1,\"address_id\":$FAR,\"items\":[{\"menu_item_id\":1,\"qty\":1}],\"payment_method\":\"cod\"}" | j 'd["id"]')
curl -sf -X POST $API/partner/orders/$FO/status "${P1[@]}" -d '{"status":"accepted"}' >/dev/null
EST=$(curl -sf $API/rider/orders/available "${RA[@]}" | j '[str(o["distance_m"])+"/"+str(o["payout_paise"]) for o in d if o["id"]=='$FO'][0]')
python3 -c "m,p='$EST'.split('/'); import sys; sys.exit(0 if 6400<int(m)<6600 and int(p) in (4900,5400) else 1)" && pass "far order shows ₹49 estimate (₹25 + 4 km × ₹6, +₹5 at peak): $EST" || fail "estimate $EST"
# city-wise pay: Etawah base ₹22 overrides the ₹25 default for orders picked up there
curl -sf $API/admin/config/rider "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['rider']['cityPay']=[{'city':'etawah ','basePayPaise':2200}]; print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null
EST2=$(curl -sf $API/rider/orders/available "${RA[@]}" | j '[o["payout_paise"] for o in d if o["id"]=='$FO'][0]')
[ "$EST2" = "4600" ] || [ "$EST2" = "5100" ] && pass "city-wise pay: Etawah base ₹22 → estimate ₹$((EST2/100))" || fail "city pay estimate $EST2"
curl -sf $API/admin/config/rider "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['rider'].pop('cityPay',None); print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null
# COD cash limit: holding ₹124 with a ₹100 limit blocks new cash orders until deposited
curl -sf $API/admin/config/rider "${AAUTH[@]}" > /tmp/mysoko-rcfg.json
python3 -c "import json; c=json.load(open('/tmp/mysoko-rcfg.json'))['config']; c['rider']['codCashLimitPaise']=10000; print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null
[ "$(code -X POST $API/rider/orders/$FO/accept "${RA[@]}")" = 409 ] && pass "rider over the COD cash limit can't take cash orders" || fail "rider over the COD cash limit can't take cash orders"
curl -sf -X POST $API/admin/riders/$RID/settlements "${AAUTH[@]}" -d "{\"kind\":\"cash_deposit\",\"amount_paise\":$ROT,\"note\":\"handed in\"}" >/dev/null
[ "$(curl -sf $API/rider/earnings "${RA[@]}" | j 'd["cashInHandPaise"]')" = "0" ] && pass "cash deposit settles rider's cash" || fail "cash deposit settles rider's cash"
curl -sf -X POST $API/rider/orders/$FO/accept "${RA[@]}" >/dev/null && pass "after depositing, rider can take cash orders again"
curl -sf -X POST $API/rider/orders/$FO/release "${RA[@]}" >/dev/null
python3 -c "import json; print(json.dumps(json.load(open('/tmp/mysoko-rcfg.json'))['config']))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null; rm -f /tmp/mysoko-rcfg.json

# ---- tiffin pass: skip / pause / rider batch / cancel + refund ----
if [ "$(curl -sf $API/config/user | j 'd["paymentsEnabled"]')" = "True" ]; then
  TODAY=$(TZ=Asia/Kolkata date +%F); TOMORROW=$(python3 -c "import datetime; print(datetime.date.fromisoformat('$TODAY')+datetime.timedelta(days=1))")
  curl -sf $API/admin/config/user "${AAUTH[@]}" > /tmp/mysoko-ucfg.json   # lunch cutoff at 00:00 so today's lunch is "being cooked"
  python3 -c "import json; c=json.load(open('/tmp/mysoko-ucfg.json'))['config']; c['tiffin']['cutoffs']['lunch']='00:00'; print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/user "${AAUTH[@]}" --data-binary @- >/dev/null
  PLAN=$(curl -sf "$API/tiffin-plans?city=Etawah" | j '[p for p in d if p["partner_id"]==1 and p["meal_type"]=="lunch"][0]["id"]')
  [ "$(code -X POST $API/user/subscriptions "${AUTH[@]}" -d '{"plan_id":'"$PLAN"',"address_id":'"$FAR"',"start_date":"'"$TODAY"'","payment_method":"online"}')" = 400 ] && pass "pass can't start on a meal already past its cutoff" || fail "pass can't start on a meal already past its cutoff"
  [ "$(code -X POST $API/user/subscriptions "${AUTH[@]}" -d '{"plan_id":'"$PLAN"',"address_id":'"$FAR"',"start_date":"'"$TOMORROW"'","payment_method":"cod"}')" = 400 ] && pass "tiffin pass is prepaid (no COD)" || fail "tiffin pass is prepaid (no COD)"
  SB=$(curl -sf -X POST $API/user/subscriptions "${AUTH[@]}" -d "{\"plan_id\":$PLAN,\"address_id\":$FAR,\"start_date\":\"$TOMORROW\",\"payment_method\":\"online\"}")
  SID=$(echo "$SB" | j 'd["id"]'); SAMT=$(echo "$SB" | j 'd["amount_paise"]')
  [ "$(echo "$SB" | j 'd["amount_paise"]==d["food_paise"]+d["gst_paise"]+d["delivery_paise"] and d["gst_paise"]==round(d["food_paise"]*0.05)')" = "True" ] && pass "pass $SID price = food + 5% GST + ₹15/meal delivery (₹$((SAMT/100)))" || fail "pass \$SID price = food + ₹15/meal delivery (₹\$((SAMT/100)))"
  MPLAN=$(curl -sf "$API/tiffin-plans?city=Etawah" | j '[p for p in d if p["partner_id"]==1 and p["meal_type"]=="lunch" and p["duration_days"]>=26][0]["id"]')
  MB=$(curl -sf -X POST $API/user/subscriptions "${AUTH[@]}" -d '{"plan_id":'"$MPLAN"',"address_id":'"$FAR"',"start_date":"'"$TOMORROW"'","payment_method":"online"}')
  [ "$(echo "$MB" | j 'str(d["offer_paise"])+"/"+str(d["food_paise"])+"/"+str(d["gst_paise"])+"/"+str(d["amount_paise"])')" = "9000/171000/8550/218550" ] && pass "monthly pass: 5% month offer off the kitchen price (₹1,800 → ₹1,710 + GST + delivery = ₹2,185.50)" || fail "month offer $(echo "$MB" | head -c 200)"
  curl -s -o /dev/null -X POST "$(echo "$SB" | j 'd["payment"]["url"]')" -d action=pay
  "${PSQL[@]}" "UPDATE subscriptions SET start_date='$TODAY' WHERE id=$SID" >/dev/null   # pretend it started today
  SUBJ() { curl -sf $API/user/subscriptions "${AUTH[@]}" | j "[s for s in d['items'] if s['id']==$SID][0]$1"; }
  [ "$(SUBJ '["status"]')" = "active" ] && pass "paid pass is active" || fail "paid pass is active"
  [ "$(code -X POST $API/user/subscriptions/$SID/skip "${AUTH[@]}" -d '{"date":"'"$TODAY"'","slot":"lunch"}')" = 400 ] && pass "can't skip a meal past its cutoff" || fail "can't skip a meal past its cutoff"
  curl -sf -X POST $API/user/subscriptions/$SID/skip "${AUTH[@]}" -d "{\"date\":\"$TOMORROW\",\"slot\":\"lunch\"}" >/dev/null
  [ "$(SUBJ '["break_days_left"]')" = "14" ] && pass "skipped tomorrow's lunch (14 break days left, meal not lost)" || fail "skipped tomorrow's lunch (14 break days left, meal not lost)"
  curl -sf -X POST $API/user/subscriptions/$SID/unskip "${AUTH[@]}" -d "{\"date\":\"$TOMORROW\",\"slot\":\"lunch\"}" >/dev/null && pass "un-skipped it"
  curl -sf -X POST $API/user/subscriptions/$SID/pause "${AUTH[@]}" -d '{"days":3}' >/dev/null
  [ "$(SUBJ '["pause_from"][:10]')" = "$TOMORROW" ] && pass "paused 3 days from the next open meal" || fail "paused 3 days from the next open meal"
  curl -sf -X POST $API/user/subscriptions/$SID/resume "${AUTH[@]}" >/dev/null
  [ "$(SUBJ '["pause_from"]')" = "None" ] && [ "$(SUBJ '["break_days_left"]')" = "15" ] && pass "resumed before it started: break days given back" || fail "resumed before it started: break days given back"
  [ "$(code -X POST $API/user/subscriptions/$SID/pause "${AUTH[@]}" -d '{"days":16}')" = 400 ] && pass "breaks capped at 15 days per pass" || fail "breaks capped at 15 days per pass"
  # kitchen calls riders; our tiffin goes into a batch
  curl -sf -X POST $API/partner/tiffin/batches "${P1[@]}" -d '{"slot":"lunch"}' >/dev/null && pass "kitchen called a rider for lunch"
  [ "$(code -X POST $API/partner/subscriptions/$SID/deliver "${P1[@]}" -d '{"slot":"lunch"}')" = 409 ] && pass "kitchen can't double-mark a tiffin that's with a rider" || fail "kitchen can't double-mark a tiffin that's with a rider"
  BID=$("${PSQL[@]}" "SELECT batch_id FROM tiffin_batch_drops WHERE subscription_id=$SID AND date='$TODAY'")
  BAV=$(curl -sf $API/rider/tiffin/available "${RA[@]}" | j '[str(b["drops"])+"/"+str(b["payout_paise"]) for b in d if b["id"]=='$BID'][0]')
  ND=${BAV%%/*}; [ "${BAV#*/}" = "$((2000 + ND * 1000))" ] && pass "batch $BID: $ND drops, rider sees ₹20 + ₹10/drop = ₹$(( (2000 + ND*1000)/100 ))"
  # city-wise tiffin pay: Etawah pickup ₹25, drop ₹12
  curl -sf $API/admin/config/rider "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['rider']['cityPay']=[{'city':'Etawah','tiffinPickupPaise':2500,'tiffinDropPaise':1200}]; print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null
  BAV2=$(curl -sf $API/rider/tiffin/available "${RA[@]}" | j '[str(b["payout_paise"]) for b in d if b["id"]=='$BID'][0]')
  [ "$BAV2" = "$((2500 + ND * 1200))" ] && pass "city-wise tiffin pay: Etawah ₹25 pickup + ₹12/drop = ₹$((BAV2/100))" || fail "city tiffin estimate $BAV2"
  BEFOREPAY=$(curl -sf $API/rider/earnings "${RA[@]}" | j 'd["today"]["payoutPaise"]')
  curl -sf -X POST $API/rider/tiffin/batches/$BID/accept "${RA[@]}" >/dev/null && pass "rider accepted the batch"
  [ "$(code -X POST $API/rider/tiffin/batches/$BID/accept -H "Authorization: Bearer $R2T")" = 409 ] && pass "second rider can't take the same batch" || fail "second rider can't take the same batch"
  curl -sf -X POST $API/rider/tiffin/batches/$BID/pickup "${RA[@]}" >/dev/null
  DROP=$("${PSQL[@]}" "SELECT id FROM tiffin_batch_drops WHERE subscription_id=$SID AND date='$TODAY'")
  curl -sf -X POST $API/rider/tiffin/drops/$DROP/deliver "${RA[@]}" >/dev/null
  curl -sf -X POST $API/rider/tiffin/batches/$BID/finish "${RA[@]}" >/dev/null || true
  [ "$(SUBJ '["meals_delivered"]')" = "1" ] && pass "rider delivered the tiffin (1 meal used)" || fail "rider delivered the tiffin (1 meal used)"
  AFTERPAY=$(curl -sf $API/rider/earnings "${RA[@]}" | j 'd["today"]["payoutPaise"]')
  [ $((AFTERPAY - BEFOREPAY)) = 3700 ] && pass "rider earned Etawah's ₹25 pickup + ₹12 drop" || fail "tiffin pay $BEFOREPAY -> $AFTERPAY"
  curl -sf $API/admin/config/rider "${AAUTH[@]}" | python3 -c "import sys,json; c=json.load(sys.stdin)['config']; c['rider'].pop('cityPay',None); print(json.dumps(c))" | curl -sf -X PUT $API/admin/config/rider "${AAUTH[@]}" --data-binary @- >/dev/null
  # cancel: unused meals refunded minus 5%
  PV=$(curl -sf $API/user/subscriptions/$SID/cancel-preview "${AUTH[@]}")
  TOT=$("${PSQL[@]}" "SELECT meals_total FROM subscriptions WHERE id=$SID")
  EXP=$(python3 -c "g=round($SAMT*($TOT-1)/$TOT); print(g-round(g*0.05))")
  [ "$(echo "$PV" | j 'd["refund_paise"]')" = "$EXP" ] && pass "cancel preview: ₹$((EXP/100)) back for $((TOT-1)) unused meals (5% fee)" || fail "refund preview $(echo "$PV" | j 'd["refund_paise"]') vs $EXP"
  curl -sf -X POST $API/user/subscriptions/$SID/cancel "${AUTH[@]}" >/dev/null
  [ "$(SUBJ '["status"]')/$(SUBJ '["refund"]["status"]')" = "cancelled/processed" ] && pass "pass cancelled, refund sent to the original payment" || fail "refund status"
  [ "$(curl -sf "$API/admin/refunds?status=processed" "${AAUTH[@]}" | j "sum(1 for r in d if r['ref_id']==$SID)")" = "1" ] && pass "refund visible to admin" || fail "refund visible to admin"
  python3 -c "import json; print(json.dumps(json.load(open('/tmp/mysoko-ucfg.json'))['config']))" | curl -sf -X PUT $API/admin/config/user "${AAUTH[@]}" --data-binary @- >/dev/null; rm -f /tmp/mysoko-ucfg.json
fi
curl -sf -X POST $API/admin/riders/$RID/block "${AAUTH[@]}" -d '{"reason":"test"}' >/dev/null
[ "$(code $API/rider/me "${RA[@]}")" = 401 ] && pass "blocked rider logged out instantly" || fail "blocked rider logged out instantly"
setcod False
UT=$(curl -sf -X POST $API/auth/otp/verify -H 'content-type: application/json' -d "{\"phone\":\"$BPHONE\",\"app\":\"user\",\"code\":\"123456\"}" | j 'd["tokens"]["accessToken"]')
[ "$(code -X POST $API/user/orders -H "Authorization: Bearer $UT" -H 'content-type: application/json' -d '{"partner_id":1,"address_id":'"$BADDR"',"items":[{"menu_item_id":1,"qty":3}],"payment_method":"cod"}')" = 400 ] && pass "with COD switched off, cash orders are refused" || fail "cod off"
echo "ALL SMOKE TESTS PASSED"
