# Tally sync and collections: step by step

Who does what:

- **Super admin** (Mithuna, Vaibhav): syncs Tally, links clients, gives staff access.
- **Staff with follow-up access:** chase overdue clients and log what happened.
- **Everyone else:** nothing changes.

Nothing in this system writes to Tally. Tally stays the master for client names and groups, and TFF follows it.

## 1. Where the connector lives

The connector is a small program that reads Tally on the office computer and hands the data to TFF. It only reads. It listens on that computer only.

- Folder: `D:\Tools\Tally Bridge\Connector\TallyConnector` (version 2.3.0)
- A zip for another computer: `D:\Tools\Tally Bridge\Connector\TallyConnector-2.3.0.zip`. The older `TallyConnector.zip` beside it is version 2.0.1 and should not be used.
- It needs Node.js 22.13 or newer on that computer. If it is missing, `start.bat` says so.

## 2. Syncing Tally (super admin, a few minutes)

Do this once a day, or whenever you want fresh numbers. Follow-up cases that have been paid close themselves during a sync.

1. On the Tally computer, open TallyPrime and open only the firm's company. Keep one company open.
2. Open the connector folder and double-click `start.bat`. A status window opens. Wait for the green "Active and Healthy".
3. Open the portal in Chrome (`https://fiscalfulcrum.in/admin`) and go to **Tally sync** in the Admin menu. The connector only talks to addresses in its `allowedOrigins` list, and `https://fiscalfulcrum.in` must be on it.
4. Click **Sync now**. It reads groups, ledgers, balances, pending bills and sales invoices. This takes about a minute.
5. A message tells you what was loaded. Anything it refused to do is shown too (see the table at the end).

The first time only:

- A box asks you to confirm the Tally company. Check the name, then confirm. Later syncs for any other company are refused.
- Chrome may ask whether the site can connect to apps on your device. Allow it.

If Sync now cannot reach the connector, use the other route: on the Tally computer open a command window in the connector folder and run `node tools/make-snapshot.mjs snapshot.json`, then use **Upload snapshot** on the Tally sync screen and choose that file.

## 3. Linking clients to Tally (super admin, first time and whenever something changes)

The Tally sync screen sorts every difference into tabs. Work through them in this order. Every bulk button shows a preview first, and nothing changes until you confirm.

1. **Ready to link:** a Tally ledger and a TFF client share a PAN and nothing else competes. Click **Link all ready pairs**.
2. **Needs a decision:** one PAN, several ledgers or clients. For each ledger choose: link it to the client, create a client for it, or ignore it.
3. **Name differs:** TFF takes Tally's name. Click **Accept all Tally names**.
4. **Group differs:** TFF takes Tally's group. Click **Accept all Tally groups**. Missing groups are created and old ones are left alone.
5. **Tally only:** a ledger with a PAN but no TFF client. Create the client, link it to an existing one, or ignore it.
6. **No PAN:** add the PAN to the client in TFF, link by hand, or ignore the ledger.
7. **Not in Tally:** clients with no ledger. Give each a reason (new client, not billed yet, dormant) or archive the ones with no tasks. Archiving can be undone only through the database, so check the list first.
8. **Ledger missing:** a linked ledger has gone from Tally. Relink or unlink it.

Clients show **Synced with Tally** on the Clients page once their name matches.

## 4. Who can see what (super admin)

Give access in **Team**, under each person's capabilities or in a role template.

| Capability | What it allows |
|---|---|
| View outstanding (`collections.view`) | See outstanding bills and their history |
| Manage billing (`collections.manage`) | Log bills sent, follow-ups, promises and payments received, assign bills |

On the person's capabilities page, set which receivables they cover: all, chosen groups or chosen clients. They see nothing until one is set. Analytics and the unbilled work report are for super admins only.

Only a super admin can create admins, promote or demote them, or reset a super admin password. A super admin can reset only their own.

## 5. Chasing overdue payments (staff with follow-up access)

1. Open **Billing**. Switch between by client, by group and by bill. Click a client or a bill to open its window with every earlier follow-up, promise and payment.
2. When you send a bill, log it. After each call, message or visit, log a follow-up with what came of it and the next date (a date is suggested: 3 days after the first chase, then 7, then 14, skipping Sundays). If the client promised to pay, add the date and amount.
3. When money is received, record it on the bill. Part payments are fine: record each instalment. The next sync checks it against Tally and marks it confirmed, not in Tally yet (after 3 days) or mismatch.
4. If Tally shows a bill paid and nobody recorded it, the bill carries a Payment received tag until you acknowledge it.
5. Each morning you get a notification when bills assigned to you are due for a follow-up.

Things to know:

- "Owed" is after unapplied credit, such as an on-account receipt, has been taken off the oldest bills.
- **Check bills** on a client means the open bills do not add up to the Tally ledger balance, so ageing is not trusted for that ledger. Ask whoever keeps the books to look at it in Tally.
- A logged follow-up cannot be edited or deleted. If you made a mistake, add another entry.

## 6. Reports (super admin)

- **Analytics (super admin):** the amount owed, overdue and over 90 days across syncs, ageing by Tally group, how many promises were kept, and each person's results. The trend appears after syncs on two or more different days.
- **Cash flow:** a 13-week forecast of the bank balance. Start is the Tally bank and cash balances. Money in is each open bill on its due date plus the days that client usually takes (or the promised date). Money out is the average of the last three finished months of payments in Tally. Set a warning level to see the first week cash is expected to fall below it. Bills over 180 days overdue and unbilled work are not counted. It is a guide, not a promise.
- **Unbilled work:** clients with completed work this financial year but no recent invoice in Tally. By default it lists clients whose last invoice is over 90 days old and who have at least 2 tasks since, plus clients with old work and no invoice at all. Change the two numbers at the top to look wider. It is a prompt to check, not a verdict: some clients are billed yearly.

## 7. If something is refused

| Message | What it means | What to do |
|---|---|---|
| Could not reach the Tally connector | The connector is not running, or the portal's address is not in its `allowedOrigins` list (the connector refuses unknown addresses and the browser shows that as a network failure), or the browser blocked the connection to local apps | Start `start.bat`. Add the exact address from the browser bar to `allowedOrigins` in the connector's `settings.json` and restart it. Allow the site to connect to local apps if Chrome asks |
| The connector does not allow this portal address | The portal's address is not in the connector's allowed list | Add it to `allowedOrigins` in the connector's `settings.json` and restart the connector |
| No company is open in Tally / more than one | The connector needs exactly one open company | Open only the firm's company |
| This snapshot is for another company | The company name differs from the one confirmed first | Open the right company |
| Missing ledgers were not checked | The snapshot was incomplete, or would hide too many ledgers | Run a full sync |
| Stored bills were kept | The sync would have removed most stored bills, or came back with no bills | Check that bill-wise details are on in Tally and run again |
| Stored invoices were kept | Same, for invoices | Run a full sync |
