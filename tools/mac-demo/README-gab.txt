KIOSQUE EXPRESS - LOCAL DEMO FOR MAC - EDITION "100 % GAB" (test build, fictional data only)

The company operates only through GABs: no agents. Customers deposit and withdraw alone at
the machine, paying or receiving e-money by QR, SMS code or approval on their phone. Below
100 000 F no ID; above, the GAB reads the ID card (up to 1 000 000 F per operation). Head
office watches the machines, replenishes and collects them, and tops up the floats.

1. Install Node.js 22 or newer (LTS) from https://nodejs.org if you don't have it.
2. Unzip this folder, then right-click "start.command" > Open > Open
   (the first time, macOS asks because the file is not from the App Store).
   Or in Terminal:  cd ~/Downloads/kiosque-demo-gab && ./start.command
3. Two browser tabs open:
   - the head-office console: http://localhost:3000/
   - the GAB screen:          http://localhost:3000/gab.html  (play a customer)

Demo account: head office 0700000001, PIN 582417.
On the GAB screen, demo ID numbers are typed (a real GAB reads the card).

Stop: close the Terminal window (or Ctrl+C). Everything resets at each start.
Simulated: operators (Orange, MTN, Moov, Wave) and cash machines. No real money moves.
To run both editions at once: PORT=3100 ./start.command in the other kit.
