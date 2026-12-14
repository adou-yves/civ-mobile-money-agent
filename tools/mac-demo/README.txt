KIOSQUE EXPRESS - LOCAL DEMO FOR MAC (test build, fictional data only)

1. Install Node.js 22 or newer (LTS) from https://nodejs.org if you don't have it.
2. Unzip this folder, then right-click "start.command" > Open > Open
   (the first time, macOS asks because the file is not from the App Store).
   Or in Terminal:  cd ~/Downloads/kiosque-demo && ./start.command
3. Two browser tabs open:
   - the app:        http://localhost:3000/
   - the GAB screen: http://localhost:3000/gab.html  (plays the cash machine)

Demo accounts (PIN 582417 for all):
   head office  0700000001
   agents       0700000101 Plateau (GAB in service), 0700000102 Adjamé (GAB in fault),
                0700000103 Yopougon (no GAB), 0700000104 Cocody (GAB low on cash),
                0700000105 Treichville (no GAB)

Stop: close the Terminal window (or Ctrl+C). Everything resets at each start.
Simulated: operators (Orange, MTN, Moov, Wave) and cash machines. No real money moves.
