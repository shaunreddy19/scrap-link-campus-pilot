# Google Maps & Routes API Setup — IIIT Guwahati (Bongora)

SCRAP-LINK centres its campus operations and Start Trip navigation on **IIIT Guwahati, Bongora, Assam 781015 (`26.0812° N, 91.5619° E`)**, near Lokpriya Gopinath Bordoloi International Airport.

> **No keys yet?** SCRAP-LINK works out of the box without API keys using a clearly labelled fallback IIIT Guwahati Bongora map, simulated campus approach route, and a real **Open in Google Maps** directions link (which requires no API key).

---

## 1. Google Cloud Setup Steps
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project with **Billing** enabled.
2. Go to **APIs & Services → Library** and enable:
   - **Maps JavaScript API**
   - **Routes API**
3. Go to **APIs & Services → Credentials → Create Credentials → API key** and create **two separate keys**:

### Key 1: Browser Map Key (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`)
- **Application restriction**: Websites (HTTP referrers)
  - Local dev: `http://localhost:3000/*`, `http://127.0.0.1:3000/*`
  - Production: `https://your-deployed-domain.com/*`
- **API restriction**: Restrict key → select **Maps JavaScript API** only.

### Key 2: Server Routes Key (`GOOGLE_ROUTES_API_KEY`)
- **Application restriction**: IP addresses (when deploying to a server with a fixed outbound IP) or None for dynamic serverless dev.
- **API restriction**: Restrict key → select **Routes API** only.
- **Security**: Never prefix this key with `NEXT_PUBLIC_`, never commit `.env.local` to Git, and never log it. SCRAP-LINK calls Routes API exclusively from the authenticated server route `POST /api/routes/compute`.

---

## 2. Local & Deployment Environment Variables
Copy `.env.example` to `.env.local` and fill in both keys:
```env
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=AIzaSy...your-browser-key
GOOGLE_ROUTES_API_KEY=AIzaSy...your-server-routes-key
```
Restart `npm run dev` (or redeploy with the same environment variables configured in Vercel/Render/Fly).

---

## 3. Presentable Demo Walkthrough (Works From Anywhere)
1. Sign in as **Rajesh Borah (Campus Operator)** → open **Map & GPS Telemetry** to view IIIT Guwahati Bongora campus pins (Main Gate, Hostel A, Hostel B, Canteen, Sorting Point — labelled as demo placements), smart bin statuses, and collector positions. Click any marker for details.
2. Open **Smart Bins & Simulator** → select `SB-01` (**Hostel A**) → scan **PET Bottles** + **Cardboard** → click **Add +2 kg (Stable 20 kg)** to auto-create and assign a pickup to **Bikram Das**.
3. Sign in as **Bikram Das (Collector)** on a phone-sized viewport → tap **Start Trip** on the Hostel A (`SB-01`) job.
4. On the Trip Screen:
   - Approve GPS (or deny GPS to test the fallback banner, then tap **Use Demo Location (Bongora Approach)**).
   - Observe the blue **Simulated collector location** marker near Bongora Airport Road, the route to Hostel A (`SB-01`), estimated road distance, ETA, **Re-centre**, and **Open in Google Maps**.
   - Tap **Move Collector Along Route →** to step into campus (planned/demo distance never alters live fleet-efficiency KPIs).
   - Tap **Mark Collected**, enter `20 kg`, and confirm — location tracking stops automatically.
