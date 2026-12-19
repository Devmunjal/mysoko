package store

import (
	"context"
	"encoding/json"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// DefaultConfig is the server-driven UI config each app loads at launch.
// Everything here can be changed from the admin panel without shipping a new app build.
func DefaultConfig(app string) map[string]any {
	name := "My Soko"
	tagline := "Ghar jaisa khana, roz ka saath"
	primary := "#FF6B35"
	sections := []string{"stories", "banners", "categories", "tiffin", "restaurants", "recipes", "stores"}
	if app == "partner" {
		name = "My Soko Partner"
		tagline = "Apni rasoi, apna business"
		primary = "#2E7D5B"
		sections = []string{"banners", "stats", "orders"}
	}
	if app == "rider" {
		name = "My Soko Rider"
		tagline = "Deliver karo, kamao"
		primary = "#3A86FF"
		sections = []string{"orders"}
	}
	return map[string]any{
		"appName":   name,
		"tagline":   tagline,
		"logoUrl":   "",
		"splashUrl": "",
		"theme": map[string]any{
			"mode":       "light",
			"primary":    primary,
			"secondary":  "#2EC4B6",
			"accent":     "#FFB703",
			"background": "#FFF8F2",
			"surface":    "#FFFFFF",
			"text":       "#1F1A17",
			"muted":      "#8C8279",
			"success":    "#2BB673",
			"danger":     "#E63946",
			"radius":     18,
			"fontScale":  1,
		},
		"features": map[string]any{
			"tiffin":        true,
			"restaurants":   true,
			"recipes":       true,
			"stories":       true,
			"marketplace":   true,
			"supportChat":   true,
			"cod":           false, // cash on delivery off for now; switch on in admin
			"onlinePayment": true,
			"liveTracking":  true,
		},
		"home": map[string]any{
			"sections":   sections,
			"greeting":   "Aaj kya khaoge?",
			"searchHint": "Search dal makhani, momos, tiffin...",
		},
		"delivery": map[string]any{
			// Customer delivery fee by cart value (GST included): under ₹200 → ₹30, ₹200+ → free.
			"slabs": []map[string]any{
				{"minPaise": 0, "feePaise": 3000},
				{"minPaise": 20000, "feePaise": 0},
			},
			"platformFeePaise":          500,
			"platformFeeFreeAbovePaise": 20000, // ₹200+ orders: no delivery fee, no platform fee
			"foodGstPct":                5,
			"cities":                    []string{"Hisar", "Etawah", "Auraiya", "Mainpuri", "Dibiyapur"},
		},
		// Tiffin pass rules. Cutoff = last time to skip/pause/cancel a meal (breakfast: the evening before).
		"tiffin": map[string]any{
			"deliveryPerMealPaise": 1500,
			"longPassOffers":       []map[string]any{{"minDays": 14, "pct": 3}, {"minDays": 26, "pct": 5}}, // off the kitchen's price
			"allowCod":             false,
			"maxBreakDays":         15,
			"cancelFeePct":         5,
			"cutoffs":              map[string]any{"breakfast": "21:00", "lunch": "09:00", "dinner": "15:00"},
		},
		"referral": map[string]any{
			"enabled": true, "referrerRewardPaise": 3000, "friendRewardPaise": 3000,
			"minOrderPaise": 14900, "validDays": 30, "maxPerMonth": 20,
		},
		"support": map[string]any{
			"phone":    "",
			"whatsapp": "",
			"email":    "",
		},
		"maintenance": map[string]any{"enabled": false, "message": "Hum jaldi wapas aayenge!"},
		"billing": map[string]any{
			"standardCommissionPct": 15, "proFeePaise": 250000, "proCommissionPct": 10, "proMinOrders": 200,
			"tiffinCommissionPct": 12, "graceDays": 3, "autoBlock": false, "switchEveryDays": 30,
		},
		"minVersion": "1.0.0",
		"rider": map[string]any{
			"basePayPaise": 2500, "baseKm": 3, "perKmPaise": 600,
			"peakBonusPaise": 500, "peakStartHour": 19, "peakEndHour": 22,
			"dailyTarget": 15, "dailyBonusPaise": 5000, "codCashLimitPaise": 200000,
			"tiffinPickupPaise": 2000, "tiffinDropPaise": 1000, "maxBatchDrops": 15,
			"maxActiveOrders": 3, "locationIntervalSec": 10,
		},
	}
}

// EnsureBase creates the app config rows and the first super admin if missing.
func EnsureBase(ctx context.Context, db *pgxpool.Pool, adminEmail, adminPassword string) error {
	for _, app := range []string{"user", "partner", "rider"} {
		b, _ := json.Marshal(DefaultConfig(app))
		if _, err := db.Exec(ctx, `INSERT INTO app_config(app,data) VALUES($1,$2) ON CONFLICT (app) DO NOTHING`, app, b); err != nil {
			return err
		}
	}
	var n int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM admins`).Scan(&n); err != nil {
		return err
	}
	if n == 0 && adminPassword != "" {
		h, err := bcrypt.GenerateFromPassword([]byte(adminPassword), 12)
		if err != nil {
			return err
		}
		if _, err := db.Exec(ctx, `INSERT INTO admins(email,name,password_hash,role) VALUES($1,'Super Admin',$2,'super')`, adminEmail, string(h)); err != nil {
			return err
		}
		slog.Info("created super admin", "email", adminEmail)
	}
	return nil
}

// SeedDemo inserts demo data once (only when there are no partners yet).
func SeedDemo(ctx context.Context, db *pgxpool.Pool) error {
	var n int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM partners`).Scan(&n); err != nil || n > 0 {
		return err
	}
	slog.Info("seeding demo data")
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	stmts := []string{
		`INSERT INTO categories(name,emoji,scope,sort) VALUES
		 ('Thali','🍛','food',1),('Pizza','🍕','food',2),('Momos','🥟','food',3),('South Indian','🥞','food',4),
		 ('Breakfast','🍳','food',5),('Chinese','🍜','food',6),('Sweets','🍮','food',7),('Rolls','🌯','food',8),
		 ('Atta & Dal','🌾','grocery',1),('Masala','🌶️','grocery',2),('Sabzi','🥬','grocery',3),('Dairy','🥛','grocery',4),
		 ('Fashion','👗','marketplace',1),('Electronics','📱','marketplace',2),('Gifts','🎁','marketplace',3)`,

		`INSERT INTO partners(phone,owner_name,business_name,type,description,address,city,cuisines,is_pure_veg,status,is_open,featured,rating,avg_prep_min,lat,lng) VALUES
		 ('9000000001','Sunita Devi','Maa Ki Rasoi','home_kitchen','Ghar ka saada, pyaar bhara khana. Roz badalta menu.','Civil Lines','Etawah','North Indian, Thali',true,'approved',true,true,4.7,30,26.7856,79.0158),
		 ('9000000002','Rahul Yadav','Pizza Point','restaurant','Cheesy pizzas aur garlic bread, oven-fresh.','Station Road','Etawah','Pizza, Fast Food',true,'approved',true,true,4.4,25,26.7790,79.0230),
		 ('9000000003','Tenzin','Himalayan Momos','restaurant','Steam, fried aur tandoori momos with spicy chutney.','Sabzi Mandi','Auraiya','Momos, Chinese',false,'approved',true,false,4.5,20,26.4633,79.5106),
		 ('9000000004','Lakshmi','Anna Idli Corner','restaurant','Soft idli, crispy dosa, garam sambhar.','Collectorate','Mainpuri','South Indian, Breakfast',true,'approved',true,false,4.3,15,27.2280,79.0240),
		 ('9000000005','Gupta Ji','Gupta Kirana Store','grocery','Recipe ka saara saaman, ek jagah.','Main Bazaar','Etawah','Grocery',true,'approved',true,false,4.6,10,26.7860,79.0200),
		 ('9000000006','Neha','Dibiyapur Gift Gallery','store','Gifts, decor aur accessories.','Market','Dibiyapur','Gifts, Fashion',true,'approved',true,false,4.2,15,26.6370,79.5500)`,
		`UPDATE partners SET billing_plan='pro', commission_pct=10, monthly_fee_paise=250000, paid_until=CURRENT_DATE+30, plan_changed_at=now() WHERE phone='9000000002'`,

		`INSERT INTO menu_items(partner_id,category_id,name,description,price_paise,mrp_paise,is_veg,bestseller,kind,unit) VALUES
		 (1,1,'Ghar Wali Thali','4 roti, dal, sabzi, chawal, salad',8900,12000,true,true,'food',''),
		 (1,1,'Mini Thali','3 roti, dal, sabzi',6500,8000,true,false,'food',''),
		 (1,5,'Aloo Paratha (2)','With dahi aur achaar',6000,7500,true,true,'food',''),
		 (1,5,'Poha','Indori style, sev ke saath',3500,4500,true,false,'food',''),
		 (2,2,'Margherita Pizza','Classic cheese, 8 inch',14900,19900,true,true,'food',''),
		 (2,2,'Paneer Tikka Pizza','Tandoori paneer, onion, capsicum',19900,24900,true,false,'food',''),
		 (2,2,'Garlic Bread','4 pcs with dip',8900,9900,true,false,'food',''),
		 (3,3,'Veg Steam Momos','8 pcs with red chutney',6000,8000,true,true,'food',''),
		 (3,3,'Chicken Fried Momos','8 pcs, crispy',9000,11000,false,true,'food',''),
		 (3,6,'Veg Chowmein','Street style',7000,8000,true,false,'food',''),
		 (4,4,'Idli Sambhar','3 idli with chutney',4500,5500,true,true,'food',''),
		 (4,4,'Masala Dosa','Crispy with aloo masala',7000,9000,true,true,'food',''),
		 (5,9,'Toor Dal','Unpolished',7900,9500,true,false,'grocery','500 g'),
		 (5,9,'Basmati Rice','Long grain',8900,11000,true,false,'grocery','1 kg'),
		 (5,9,'Besan','Fresh chana besan',4500,5500,true,false,'grocery','500 g'),
		 (5,10,'Haldi Powder','Pure turmeric',2500,3000,true,false,'grocery','100 g'),
		 (5,10,'Garam Masala','Homestyle blend',4000,5000,true,false,'grocery','100 g'),
		 (5,10,'Jeera','Whole cumin',3500,4000,true,false,'grocery','100 g'),
		 (5,11,'Pyaaz','Fresh onions',3000,3500,true,false,'grocery','1 kg'),
		 (5,11,'Tamatar','Desi tomatoes',2500,3000,true,false,'grocery','500 g'),
		 (5,12,'Paneer','Fresh malai paneer',9000,10000,true,false,'grocery','200 g'),
		 (5,12,'Dahi','Thick curd',3500,4000,true,false,'grocery','400 g'),
		 (5,12,'Desi Ghee','Pure cow ghee',29900,34900,true,false,'grocery','500 ml'),
		 (6,15,'Photo Frame','Wooden, 6x8',24900,34900,true,false,'product',''),
		 (6,13,'Cotton Dupatta','Hand block print',39900,59900,true,false,'product',''),
		 (6,15,'Diya Set','Set of 6 clay diyas',14900,19900,true,false,'product',''),
		 (5,12,'Doodh (Full Cream)','Taaza doodh, roz subah',3400,3600,true,true,'grocery','500 ml'),
		 (5,12,'Bread','Fresh brown bread',4500,5000,true,false,'grocery','400 g')`,

		`INSERT INTO tiffin_plans(partner_id,name,description,meal_type,duration_days,meals_per_day,price_paise,menu_preview,is_veg) VALUES
		 (1,'Student Lunch – Monthly','Roz dopahar ka khana, 26 din','lunch',26,1,180000,'Mon: Rajma Chawal · Tue: Kadhi · Wed: Chole · Thu: Dal Makhani · Fri: Paneer · Sat: Special',true),
		 (1,'Lunch + Dinner – Monthly','Dono time ka khana','lunch_dinner',26,2,320000,'Roti, dal, sabzi, chawal + Sunday special',true),
		 (1,'Weekly Trial','7 din try karein','lunch',7,1,55000,'Ghar ka saada khana',true),
		 (4,'South Breakfast – Monthly','Idli / dosa / upma roz subah','breakfast',26,1,130000,'Rotating South Indian breakfast',true)`,

		`INSERT INTO recipes(title,description,story,prep_min,cook_min,servings,difficulty,is_veg,tags,steps) VALUES
		 ('Dal Tadka','Har ghar ki shaan — simple dal with jeera tadka.','Nani kehti thi, achhi dal ka raaz hai dheemi aanch aur pyaar se laga tadka. Etawah ki sardiyon mein garam dal-chawal se behtar kuch nahi.',10,25,4,'easy',true,'dal,comfort,quick',
		  '["Dal ko 30 min bhigo kar dho lein.","Pressure cooker mein dal, haldi, namak aur 3 cup paani daal kar 3 seeti lagayein.","Kadhai mein ghee garam karein, jeera chatkayein.","Pyaaz sunhara karein, phir tamatar aur masale daalein.","Tadka dal mein milayein, 5 min ubaal aane dein.","Dhaniya daal kar garam chawal ke saath parosein."]'),
		 ('Paneer Bhurji','10 minute mein protein wala nashta.','Hostel ke dino ki sabse pakki dost — paneer bhurji. Raat ke 11 baje bhi ban jaaye, aur sab ko pasand aaye.',5,10,2,'easy',true,'paneer,breakfast,quick',
		  '["Paneer ko haath se masal lein.","Ghee mein jeera aur pyaaz bhoonein.","Tamatar, haldi, garam masala daal kar pakayein.","Paneer milakar 3 min tak chalayein.","Dhaniya daal kar roti ke saath khaayein."]'),
		 ('Besan Chilla','Healthy aur jaldi banne wala chilla.','Jab ghar mein sabzi khatam ho, tab besan ka chilla hi bachata hai. Maa ki favourite emergency recipe.',5,15,2,'easy',true,'breakfast,healthy',
		  '["Besan mein namak, haldi, jeera aur paani daal kar ghol banayein.","Pyaaz aur tamatar baarik kaat kar milayein.","Tawe par ghee laga kar ghol phailayein.","Dono taraf sunhara sekein.","Hari chutney ke saath parosein."]')`,

		`INSERT INTO recipe_ingredients(recipe_id,name,quantity,menu_item_id,sort) VALUES
		 (1,'Toor Dal','1 cup',13,1),(1,'Haldi Powder','1/2 tsp',16,2),(1,'Jeera','1 tsp',18,3),(1,'Pyaaz','1 medium',19,4),(1,'Tamatar','2',20,5),(1,'Desi Ghee','2 tbsp',23,6),
		 (2,'Paneer','200 g',21,1),(2,'Pyaaz','1',19,2),(2,'Tamatar','1',20,3),(2,'Garam Masala','1/2 tsp',17,4),(2,'Jeera','1/2 tsp',18,5),
		 (3,'Besan','1 cup',15,1),(3,'Haldi Powder','pinch',16,2),(3,'Pyaaz','1',19,3),(3,'Tamatar','1',20,4),(3,'Dahi','for serving',22,5)`,

		`INSERT INTO stories(title,caption,bg_color,recipe_id,partner_id,sort) VALUES
		 ('Dal Tadka','Nani ki dal ka raaz 🍲','#FF6B35',1,NULL,1),
		 ('Pizza Point','Aaj 20% off! 🍕','#E63946',NULL,2,2),
		 ('Paneer Bhurji','10 min recipe ⚡','#2EC4B6',2,NULL,3),
		 ('Maa Ki Rasoi','Naya monthly tiffin 🍱','#FFB703',NULL,1,4)`,

		`INSERT INTO banners(app,title,subtitle,bg_color,action_type,action_value,sort) VALUES
		 ('user','Monthly tiffin, 5% off','Ghar jaisa khana, roz time pe · free delivery','#FF6B35','tiffin','',1),
		 ('user','Pehla order ₹50 OFF','Code: SOKO50','#2EC4B6','coupon','SOKO50',2),
		 ('user','Khud banao, hum saaman layenge','Recipes + ingredients ek tap mein','#FFB703','recipe','1',3),
		 ('partner','Zyada orders chahiye?','Apna menu photos ke saath update karein','#2E7D5B','none','',1)`,

		`INSERT INTO coupons(code,title,description,discount_type,value,max_discount_paise,min_order_paise,per_user_limit,first_order_only,valid_to) VALUES
		 ('SOKO50','₹50 off your first order','Flat ₹50 off on your first order of ₹199 or more','flat',5000,0,19900,1,true,now()+interval '365 days'),
		 ('TIFFIN20','Flat ₹20 off','On orders above ₹149','flat',2000,0,14900,5,false,now()+interval '90 days')`,
	}
	for _, s := range stmts {
		if _, err := tx.Exec(ctx, s); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
