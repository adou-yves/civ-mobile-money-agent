# Agent app (Flutter)

French-language app for the kiosk counter: balances per operator, record a deposit or withdrawal, end-of-day close. Operations are queued on the device and synced when the network is back; each carries a device-generated `clientId`, so resending never double-counts.

```bash
flutter pub get
flutter test
flutter run --dart-define=API_URL=http://10.0.2.2:3000 --dart-define=KIOSK_ID=<kiosk id>
```

Build-time settings: `API_URL`, `KIOSK_ID`, `AGENT_ID` (until sign-in exists), `KYC_ID_REQUIRED_FROM_XOF` (must match the backend).
