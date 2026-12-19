package server

import (
	"context"
	"encoding/json"
	"math"
	"sort"
	"strings"
	"time"
)

// Customer fees, rider pay and distances. All amounts are in paise; every number comes from app config
// (user app: "delivery", rider app: "rider") with the defaults below as a fallback.

// ---------- customer fees ----------

type feeSlab struct {
	MinPaise int `json:"minPaise"`
	FeePaise int `json:"feePaise"`
}

// customerFees returns the delivery fee (by cart-value slab), the platform fee (waived from a cart value)
// and the GST on food for a cart subtotal. Defaults: under ₹200 → ₹30 + ₹5; ₹200+ → both free; GST 5%.
func customerFees(cfg map[string]any, subtotal int) (delivery, platform, gst int) {
	slabs := []feeSlab{{0, 3000}, {20000, 0}}
	platform = 500
	platformFreeAbove := 20000
	gstPct := 5.0
	d, _ := cfg["delivery"].(map[string]any)
	if d != nil {
		if raw, ok := d["slabs"].([]any); ok && len(raw) > 0 {
			slabs = slabs[:0]
			for _, x := range raw {
				m, _ := x.(map[string]any)
				min, _ := num(m, "minPaise")
				fee, _ := num(m, "feePaise")
				if min >= 0 && fee >= 0 {
					slabs = append(slabs, feeSlab{int(min), int(fee)})
				}
			}
		} else if fee, ok := num(d, "feePaise"); ok { // older single-fee config
			free, _ := num(d, "freeAbovePaise")
			slabs = []feeSlab{{0, int(fee)}}
			if free > 0 {
				slabs = append(slabs, feeSlab{int(free), 0})
			}
		}
		if v, ok := num(d, "platformFeePaise"); ok && v >= 0 {
			platform = int(v)
		}
		if v, ok := num(d, "platformFeeFreeAbovePaise"); ok && v >= 0 {
			platformFreeAbove = int(v)
		}
		if v, ok := num(d, "foodGstPct"); ok && v >= 0 && v <= 28 {
			gstPct = v
		}
	}
	sort.Slice(slabs, func(i, j int) bool { return slabs[i].MinPaise < slabs[j].MinPaise })
	for _, sl := range slabs {
		if subtotal >= sl.MinPaise {
			delivery = sl.FeePaise
		}
	}
	if platformFreeAbove > 0 && subtotal >= platformFreeAbove {
		platform = 0
	}
	gst = foodGST(subtotal, gstPct)
	return delivery, platform, gst
}

// foodGST is the GST on the food value (restaurant service, 5% by default), rounded to the paisa.
func foodGST(food int, pct float64) int {
	return int(math.Round(float64(food) * pct / 100))
}

func gstPct(cfg map[string]any) float64 {
	if d, _ := cfg["delivery"].(map[string]any); d != nil {
		if v, ok := num(d, "foodGstPct"); ok && v >= 0 && v <= 28 {
			return v
		}
	}
	return 5
}

// ---------- distance ----------

const roadFactor = 1.3 // straight-line → road distance in town

func haversineM(lat1, lng1, lat2, lng2 float64) float64 {
	const r = 6371000.0
	rad := math.Pi / 180
	dLat, dLng := (lat2-lat1)*rad, (lng2-lng1)*rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * r * math.Asin(math.Sqrt(a))
}

// roadDistanceM estimates the drive from the kitchen to the customer. nil when either side has no pin.
func roadDistanceM(pLat, pLng *float64, addr json.RawMessage) *int {
	var a struct {
		Lat *float64 `json:"lat"`
		Lng *float64 `json:"lng"`
	}
	if pLat == nil || pLng == nil || json.Unmarshal(addr, &a) != nil || a.Lat == nil || a.Lng == nil {
		return nil
	}
	if !validCoord(*pLat, *pLng) || !validCoord(*a.Lat, *a.Lng) {
		return nil
	}
	m := int(math.Round(haversineM(*pLat, *pLng, *a.Lat, *a.Lng) * roadFactor))
	return &m
}

// ---------- rider pay ----------

type riderSettings struct {
	BasePayPaise      int     `json:"basePayPaise"`
	BaseKm            float64 `json:"baseKm"`
	PerKmPaise        int     `json:"perKmPaise"`
	PeakBonusPaise    int     `json:"peakBonusPaise"`
	PeakStartHour     int     `json:"peakStartHour"`
	PeakEndHour       int     `json:"peakEndHour"`
	DailyTarget       int     `json:"dailyTarget"`
	DailyBonusPaise   int     `json:"dailyBonusPaise"`
	CodCashLimitPaise int     `json:"codCashLimitPaise"`
	TiffinPickupPaise int     `json:"tiffinPickupPaise"`
	TiffinDropPaise   int     `json:"tiffinDropPaise"`
	MaxBatchDrops     int     `json:"maxBatchDrops"`
	MaxActiveOrders   int     `json:"maxActiveOrders"`
	LocationInterval  int     `json:"locationIntervalSec"`
	// Per-city overrides for order and tiffin pay, keyed by lower-case city. Cities without a row use the defaults above.
	CityPay map[string]cityPay `json:"cityPay"`
}

// cityPay overrides the order and tiffin pay rules in one city. A nil field means "use the default".
type cityPay struct {
	City           string   `json:"city"`
	BasePayPaise   *int     `json:"basePayPaise,omitempty"`
	BaseKm         *float64 `json:"baseKm,omitempty"`
	PerKmPaise     *int     `json:"perKmPaise,omitempty"`
	PeakBonusPaise *int     `json:"peakBonusPaise,omitempty"`
	TiffinPickup   *int     `json:"tiffinPickupPaise,omitempty"`
	TiffinDrop     *int     `json:"tiffinDropPaise,omitempty"`
}

func cityKey(c string) string { return strings.ToLower(strings.TrimSpace(c)) }

// forCity returns the pay rules for orders picked up in this city.
func (rs riderSettings) forCity(city string) riderSettings {
	cp, ok := rs.CityPay[cityKey(city)]
	if !ok {
		return rs
	}
	if cp.BasePayPaise != nil {
		rs.BasePayPaise = *cp.BasePayPaise
	}
	if cp.BaseKm != nil {
		rs.BaseKm = *cp.BaseKm
	}
	if cp.PerKmPaise != nil {
		rs.PerKmPaise = *cp.PerKmPaise
	}
	if cp.PeakBonusPaise != nil {
		rs.PeakBonusPaise = *cp.PeakBonusPaise
	}
	if cp.TiffinPickup != nil {
		rs.TiffinPickupPaise = *cp.TiffinPickup
	}
	if cp.TiffinDrop != nil {
		rs.TiffinDropPaise = *cp.TiffinDrop
	}
	return rs
}

// estimate is what an order would pay if delivered now (without the daily bonus).
func (rs riderSettings) estimate(distanceM *int, at time.Time) int {
	return rs.orderPay(distanceM, at, false).TotalPaise
}

func (s *Server) riderSettings(ctx context.Context) riderSettings {
	rs := riderSettings{BasePayPaise: 2500, BaseKm: 3, PerKmPaise: 600, PeakBonusPaise: 500, PeakStartHour: 19, PeakEndHour: 22,
		DailyTarget: 15, DailyBonusPaise: 5000, CodCashLimitPaise: 200000, TiffinPickupPaise: 2000, TiffinDropPaise: 1000,
		MaxBatchDrops: 15, MaxActiveOrders: 3, LocationInterval: 10}
	m, _ := s.configMap(ctx, "rider")["rider"].(map[string]any)
	if m == nil {
		return rs
	}
	set := func(key string, dst *int, min, max float64) {
		if v, ok := num(m, key); ok && v >= min && v <= max {
			*dst = int(v)
		}
	}
	set("basePayPaise", &rs.BasePayPaise, 0, 100000)
	set("perKmPaise", &rs.PerKmPaise, 0, 10000)
	set("peakBonusPaise", &rs.PeakBonusPaise, 0, 100000)
	set("peakStartHour", &rs.PeakStartHour, 0, 24)
	set("peakEndHour", &rs.PeakEndHour, 0, 24)
	set("dailyTarget", &rs.DailyTarget, 0, 200)
	set("dailyBonusPaise", &rs.DailyBonusPaise, 0, 1000000)
	set("codCashLimitPaise", &rs.CodCashLimitPaise, 0, 10000000)
	set("tiffinPickupPaise", &rs.TiffinPickupPaise, 0, 100000)
	set("tiffinDropPaise", &rs.TiffinDropPaise, 0, 100000)
	set("maxBatchDrops", &rs.MaxBatchDrops, 1, 50)
	set("maxActiveOrders", &rs.MaxActiveOrders, 1, 10)
	set("locationIntervalSec", &rs.LocationInterval, 5, 120)
	if v, ok := num(m, "baseKm"); ok && v >= 0 && v <= 50 {
		rs.BaseKm = v
	}
	if rows, ok := m["cityPay"].([]any); ok {
		rs.CityPay = map[string]cityPay{}
		for _, x := range rows {
			o, _ := x.(map[string]any)
			city, _ := o["city"].(string)
			if cityKey(city) == "" {
				continue
			}
			cp := cityPay{City: strings.TrimSpace(city)}
			intField := func(key string, max float64) *int {
				if v, ok := num(o, key); ok && v >= 0 && v <= max {
					n := int(v)
					return &n
				}
				return nil
			}
			cp.BasePayPaise = intField("basePayPaise", 100000)
			cp.PerKmPaise = intField("perKmPaise", 10000)
			cp.PeakBonusPaise = intField("peakBonusPaise", 100000)
			cp.TiffinPickup = intField("tiffinPickupPaise", 100000)
			cp.TiffinDrop = intField("tiffinDropPaise", 100000)
			if v, ok := num(o, "baseKm"); ok && v >= 0 && v <= 50 {
				cp.BaseKm = &v
			}
			rs.CityPay[cityKey(city)] = cp
		}
	}
	return rs
}

// riderPay is the breakdown stored on each delivered order.
type riderPay struct {
	BasePaise     int     `json:"basePaise"`
	DistancePaise int     `json:"distancePaise"`
	PeakPaise     int     `json:"peakPaise"`
	BonusPaise    int     `json:"bonusPaise"`
	TotalPaise    int     `json:"totalPaise"`
	Km            float64 `json:"km"`
}

func (rs riderSettings) isPeak(at time.Time) bool {
	h := at.In(ist).Hour()
	return rs.PeakEndHour > rs.PeakStartHour && h >= rs.PeakStartHour && h < rs.PeakEndHour
}

// extraKmPay pays every started km beyond the base distance (3.2 km → 1 extra km).
func (rs riderSettings) extraKmPay(distanceM *int) (int, float64) {
	if distanceM == nil {
		return 0, 0
	}
	km := float64(*distanceM) / 1000
	extra := math.Ceil(km - rs.BaseKm - 1e-9)
	if extra < 0 {
		extra = 0
	}
	return int(extra) * rs.PerKmPaise, math.Round(km*10) / 10
}

// orderPay works out what a regular delivery pays. bonus is true when it is the rider's Nth delivery of the day.
func (rs riderSettings) orderPay(distanceM *int, at time.Time, bonus bool) riderPay {
	p := riderPay{BasePaise: rs.BasePayPaise}
	p.DistancePaise, p.Km = rs.extraKmPay(distanceM)
	if rs.isPeak(at) {
		p.PeakPaise = rs.PeakBonusPaise
	}
	if bonus {
		p.BonusPaise = rs.DailyBonusPaise
	}
	p.TotalPaise = p.BasePaise + p.DistancePaise + p.PeakPaise + p.BonusPaise
	return p
}

// istDayStart is midnight today in India.
func istDayStart(t time.Time) time.Time {
	t = t.In(ist)
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, ist)
}
