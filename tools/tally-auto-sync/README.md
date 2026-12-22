# Automatic Tally sync

A small helper for the computer that runs Tally. Monday to Saturday at 10:30, 13:30 and 16:30 it reads the Tally
connector on that computer and sends the result to the portal, as Sync now does. It changes nothing in Tally or in the connector.

Set up, once:

1. In the portal, open Tally sync and press "Create key". Copy the key; it is shown once.
2. Copy this folder to the Tally computer, for example to `C:\TallyAutoSync`. `main.ts` is not needed there.
3. Double-click `setup.bat`, press Enter for the portal address, and paste the key.
4. Double-click `sync-now.bat` to try it.

Tally (with only the firm's company open) and the connector must be running at those times, with someone signed in to Windows.
If they are not, that run is skipped and the Tally sync page says why. `sync-log.txt` keeps the same notes.

The key is kept in `settings.json` in this folder. It can only send Tally data. To stop it, press "Switch off" in the portal,
or run `remove.bat` to remove the schedule.

After changing `main.ts` or the code it uses, run `npm run build:tally-auto-sync` and copy `tally-auto-sync.mjs` again.
