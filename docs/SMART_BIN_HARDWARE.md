# Connecting Real Smart Bin Hardware (ESP32 + Load Cell + Camera)

SCRAP-LINK's Smart Bin Simulator uses the **exact same HTTP API endpoints** as physical hardware. When you are ready to connect an ESP32 load-cell controller (e.g., HX711 + 50 kg load cell) and a bin-opening camera module (e.g., ESP32-CAM or Raspberry Pi vision unit), point them to the endpoints below with the bin's `x-device-key` header.

## Seeded Device Credentials (Local Pilot)
| Bin Code | Location | `deviceId` | Demo `x-device-key` |
|---|---|---|---|
| `BIN-BRH-01` | Brahmaputra Hostel (Block A) | `ESP32-SB-01` | `demo-key-sb-01` |
| `BIN-BRH-02` | Brahmaputra Hostel (Block A) | `ESP32-SB-02` | `demo-key-sb-02` |
| `BIN-KMK-01` | Kamakhya Hostel (Block B) | `ESP32-SB-03` | `demo-key-sb-03` |
| `BIN-CNT-01` | Central Campus Canteen | `ESP32-SB-04` | `demo-key-sb-04` |
| `BIN-MRF-01` | North Campus MRF | `ESP32-SB-05` | `demo-key-sb-05` |

> In production, rotate `smart_bins.device_api_key` to high-entropy secrets and serve over HTTPS.

---

## 1. Weight & Optional Fill Reading Payload (ESP32 Load Cell)
Send the **net waste weight** (total measured weight minus the empty tare weight of the bin). `fillPct` is optional and kept separate from weight.

```http
POST /api/devices/smart-bins/ESP32-SB-01/readings
Content-Type: application/json
x-device-key: demo-key-sb-01

{
  "eventId": "esp32-sb01-20261216-000142",
  "netWeightKg": 20.1,
  "fillPct": 82,
  "timestamp": "2026-12-16T05:30:00Z"
}
```

### Server Guarantees
- **Idempotency**: Duplicate `eventId` values are ignored safely (`ignored: true, ignoreReason: "duplicate_event"`).
- **Out-of-order protection**: Readings older than `smart_bins.last_reading_at` are archived in `smart_bin_readings` without overwriting the latest state.
- **Stability window**: A pickup is triggered only after `stability_window_readings` consecutive readings (default: `2`) meet or exceed `pickup_threshold_kg` (default: `20 kg`).
- **Single open auto-pickup**: Enforced both in application logic and via PostgreSQL partial unique index `idx_one_open_autopickup_per_bin`.
- **Collection reset**: After a collector completes the job, the bin enters `awaiting_reset`. Once a stable reading falls below `reset_threshold_kg` (default: `5 kg`), it automatically rearms. If high weight persists after collection, the bin is flagged `needs_check` and the operator is notified.

---

## 2. Camera Deposit Scan Payload (Bin Camera / Scanning Station)
Whenever the camera classifies an item dropped into the bin opening (or detects an opaque/unclassifiable bag):

```http
POST /api/devices/smart-bins/ESP32-SB-01/scans
Content-Type: application/json
x-device-key: demo-key-sb-01

{
  "eventId": "cam-sb01-20261216-000089",
  "predictedCategory": "PET",
  "confidence": 0.94,
  "status": "classified",
  "imageRef": "https://storage.example/scans/sb01-000089.jpg",
  "scannedAt": "2026-12-16T05:29:48Z"
}
```

- Supported `predictedCategory`: `PET`, `cardboard`, `electronics`, `metal`, `glass`, `mixed`, `unknown`.
- If the camera is offline or a scan arrives **after** the weight threshold already triggered a pickup, SCRAP-LINK still creates the pickup immediately with `"Scan unavailable"` / `"Scan pending"`, and automatically attaches the scan summary when late scan events arrive.
