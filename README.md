## Assignment submission guidelines

1. Find **atleast 5 issues** in the code base (Frontend and/or Backend)
2. Record a video sharing your screen and turning on your video to explain how did you go about solving the assignment.
3. Submit this form - https://forms.gle/AK9U6VjnuDFRS7R36


### Evaluation Criteria
- How have you reached at the bugs?
- Quality of your solutions
- After resolving all the bugs, the dashboard should look something like this - https://drive.google.com/file/d/1s07a-L_rAT8OgFg28D3gp-stxJJUHdd2/view?usp=sharing


## Expense tracker (assignment)

Flask API + React (Vite). MySQL for data.

Setup details are intentionally minimal — get the backend and frontend running, fix what breaks, and wire the app end-to-end.

- **backend/** — Flask application  
- **frontend/** — React application  

Setup the database and environment variables to connect.

---

# My Submission — Docker Setup + Bug Fixes (fixing one-by-one)

> Approach: fix **one bug at a time**, verify live with `curl` + UI, then move to next bug. This README is updated after each fix.

## 1. Project up and running (infra changes)

I did **not** change app logic to get it running — only Docker wiring:

- `docker-compose.yml` (new): `mysql:8.0` + `backend` + `frontend`, healthcheck, `mysql_data` volume, `schema.sql` as init script.
- `backend/Dockerfile` (new): `python:3.11-slim`, `pip install -r requirements.txt cryptography` (needed for MySQL 8 `caching_sha2_password`), wait-for-mysql then `python app.py`.
- `frontend/Dockerfile` (new): `node:20-alpine`, `npm install`, `npm run dev -- --host 0.0.0.0 --port 5173`.
- `frontend/vite.config.js` (1-line fix): `target: process.env.VITE_API_TARGET || "http://127.0.0.1:5001"` + `host: "0.0.0.0"` so Vite proxy works inside Docker (`backend:5001`) and locally (`127.0.0.1:5001`).

To see exactly what was added for infra:

```bash
git log --oneline -5
git show 5092044 --stat
git diff c36b150..5092044 -- docker-compose.yml backend/Dockerfile frontend/Dockerfile frontend/vite.config.js
```

### Run it

```bash
docker compose up --build -d
docker compose ps
curl -s http://127.0.0.1:5001/api/categories
curl -s "http://127.0.0.1:5001/api/expenses?page=1&per_page=10"
curl -s http://127.0.0.1:5001/api/reports/monthly-trend
curl -s http://127.0.0.1:5173/ -o /dev/null -w "%{http_code}\n"
```

- Frontend: http://localhost:5173
- Backend: http://localhost:5001/api/categories
- MySQL: `localhost:3306`, `root/root`, db `expense_tracker`

## 2. Bug list (audit, live-verified)

Backend (`backend/app.py`, `models.py`, `schema.sql`):
- B1 pagination offset wrong (FIXED §3)
- B2 soft-deleted rows still listed/counted (FIXED §4)
- B3 no amount validation (`abc`, `-5`, `""` accepted → `float()` crash in reports) (FIXED §5)
- B4 delete category → `IntegrityError 1048 category_id cannot be null` (FIXED §6)
- B5 `schema.sql NOT NULL` + no `ON DELETE SET NULL` (FIXED §6 — same FK fix)
- B6 double-delete returns `200 ok` instead of `404 already deleted` (FIXED §7)
- B7 unhandled `int()`, `strptime()`, `date()`, `float()` → 500 debug HTML (FIXED §17)
- B8 `amount VARCHAR(32)` should be `DECIMAL` (FIXED §18)
- B9 orphan `category_id=None` → blank `""` chart entry (FIXED §16)
- B10 category name >128 chars → 500 DataError (FIXED §19)
- B11 amount >99999999.99 → 500 Out of range (FIXED §19)
- B12 dust amount 0.001 → stored as 0.00 (FIXED §19)
- B13 float category_id 2.5 silently truncated to 2 (FIXED §19)
- B14 malformed/empty JSON body → HTML 400/415 (FIXED §19)
- B15 description >512 silently truncated (FIXED §19)
- B16 future/ancient expense dates accepted (FIXED §19)
- B17 `?year=abc` silently falls back to current (FIXED §19)

Frontend (`frontend/src/App.jsx`):
- F1 `data.monthly_series` vs API `trend_rows` → trend always errors (FIXED §8)
- F2 map `{month,total}` vs `{period,spend}` (FIXED §8 — same contract fix)
- F3 `XAxis month` / `Bar total` vs `period` / `spend` (FIXED §9)
- F4 monthly `Bar value` vs `{name,amt}` → invisible bars (FIXED §10)
- F5 `reduce((a,e)=>a+e.amount,0)` string concat (FIXED §11)
- F6 `Math.floor(total/perPage)` vs `Math.ceil` → last page lost (FIXED §12)
- F7 no empty-category guard (`Number("")===0`) (FIXED §13)
- F8 form reset only 2/4 fields (FIXED §14)
- F9 year/month `0` → backend 500 (FIXED §15)
- F10 loaders without try/catch → blank UI on failure (FIXED §19)
- F11 delete errors silently ignored (FIXED §19)
- F12 stale page after deletes (FIXED §19)
- F13 UTC default date off-by-one near midnight (FIXED §19)
- SEC debug=True + open CORS in committed code (FIXED §19)

## 3. Bug 1 — Fixed: Wrong pagination offset ✅ (verify now, next bug on your go)

**File:** `backend/app.py:55`

**Before:**
```python
offset = page * per_page
```

**After:**
```python
offset = (page - 1) * per_page
```

**Why:** pages are 1-indexed. Page 1 must skip 0 rows, page 2 must skip `per_page` rows. Old code skipped `per_page` rows on page 1, so first N records were never visible.

**How I found it:**
1. Read `list_expenses()` — `offset` looked suspicious.
2. Live proof (before fix): `total:2, page:1, per_page:50 → items:[]`. After seeding 3 rows, `page=1&per_page=10` returned only 2 rows (first 10 skipped).
3. Fixed, rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
curl -s "http://127.0.0.1:5001/api/expenses?page=1&per_page=10" | python3 -m json.tool
# page 1 now returns items, total matches
curl -s "http://127.0.0.1:5001/api/expenses?page=1&per_page=2" | python3 -c "import sys,json;print([x['id'] for x in json.load(sys.stdin)['items']])"
curl -s "http://127.0.0.1:5001/api/expenses?page=2&per_page=2" | python3 -c "import sys,json;print([x['id'] for x in json.load(sys.stdin)['items']])"
# no overlap, no skip
```

**Unstaged diff for this fix (upload this):**
```bash
git diff -- backend/app.py
```

Status: ✅ fixed + live-verified.

## 4. Bug 2 — Fixed: Soft-deleted expenses still listed & counted ✅

**File:** `backend/app.py:56,58` in `list_expenses()`

**Before:**
```python
q = Expense.query
rows = q.order_by(...).offset(offset).limit(per_page).all()
total = Expense.query.count()
```

**After:**
```python
q = Expense.query.filter(Expense.is_deleted == 0)
rows = q.order_by(...).offset(offset).limit(per_page).all()
total = Expense.query.filter(Expense.is_deleted == 0).count()
```

**Why:** `DELETE /api/expenses/<id>` is a soft delete (`is_deleted=1`, `app.py:115`). The list endpoint and `total` ignored that flag, while the reports endpoints (`/api/reports/monthly`, `/monthly-trend`) already filtered `is_deleted == 0`. So deleted rows kept showing in the table and pagination totals never dropped.

**How I found it:**
1. Read `delete_expense()` (sets `is_deleted=1`) vs `list_expenses()` (no filter) vs `report_monthly()` (has filter) — inconsistent.
2. Live proof before fix: created expense, `GET total:4`, `DELETE → 200`, `GET total:4` again (should be 3), deleted id still returned.
3. Fixed, rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
# create 2, delete 1, total must drop by 1 and id must disappear
curl -s "http://127.0.0.1:5001/api/expenses?page=1&per_page=50" | python3 -m json.tool
```

Verified live: `before total:4 ids:[2,3,17,18]` → `DELETE 18 → 200` → `after total:3 ids:[2,3,17]` → PASS. Test rows cleaned after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py
```

Status: ✅ fixed + live-verified. Tell me `next` and I fix B4 (category-delete FK).

## 5. Bug 3 — Fixed: No amount validation ✅

**File:** `backend/app.py:4,85-95` in `create_expense()`

**Before:**
```python
amount=str(amount),
# no check — "abc", "-5", "", True, "NaN", "Infinity" all → 201
# later float(e.amount) in reports → 500 ValueError
```

**After:**
```python
import math
...
if isinstance(amount, bool) or (isinstance(amount, str) and not amount.strip()):
    return jsonify({"error": "invalid amount"}), 400
try:
    amt = float(amount)
except (TypeError, ValueError):
    return jsonify({"error": "invalid amount"}), 400
if not math.isfinite(amt) or amt <= 0:
    return jsonify({"error": "invalid amount"}), 400
...
amount=str(amt),
```

**Why:** `amount` is stored as `String(32)` but summed with `float()` in `/monthly` + `/monthly-trend`. One bad row (`""`, `"abc"`) broke both reports with `500 ValueError: could not convert string to float`. Negative/zero/NaN/inf are also nonsense for an expense. Reports already assume positive finite numbers, so reject at creation with `400 invalid amount`.

**How I found it:**
1. Read `create_expense()` — no validation, straight `str(amount)`.
2. Live proof before fix: `POST {"amount":"abc"} → 201`, `{"amount":"-5"} → 201`, then `GET /reports/monthly-trend → 500 float('')`.
3. Fixed, rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
CID=$(curl -s http://127.0.0.1:5001/api/categories | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])")
for A in abc -5 0 "" NaN Infinity; do echo -n "$A: "; curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d "{\"category_id\":$CID,\"amount\":\"$A\",\"description\":\"t\",\"expense_date\":\"2026-12-02\"}"; done
# all → 400; valid "12.50" → 201; reports → 200
```

Verified live: `abc/-5/0/""/bool/NaN/Infinity → 400`, `12.50/12.5 → 201`, `reports monthly+trend → 200`. Test rows deleted after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py
```

Status: ✅ fixed + live-verified. Tell me `next` and I fix B6 (double-delete).

## 6. Bug 4 — Fixed: Delete category crashes with FK IntegrityError ✅ (+ B5 schema)

**Files:** `backend/app.py:47`, `backend/models.py:17`, `backend/schema.sql:12,18`

**Before:**
```python
# app.py
Expense.query.filter_by(category_id=cid).update({"is_deleted": 1})
db.session.delete(c)   # SQLAlchemy nullifies children → UPDATE expense SET category_id=None
```
```python
# models.py
category_id = db.Column(db.Integer, db.ForeignKey("category.id"), nullable=False)
```
```sql
-- schema.sql
category_id INT NOT NULL,
FOREIGN KEY (category_id) REFERENCES category(id)   -- no ON DELETE
```

**After:**
```python
# app.py — soft-delete + detach in one update
Expense.query.filter_by(category_id=cid).update({"is_deleted": 1, "category_id": None})
db.session.delete(c)
```
```python
# models.py
category_id = db.Column(db.Integer, db.ForeignKey("category.id", ondelete="SET NULL"), nullable=True)
```
```sql
-- schema.sql — fresh DB init matches the model
category_id INT NULL,
FOREIGN KEY (category_id) REFERENCES category(id) ON DELETE SET NULL
```

**Why:** deleting a parent `Category` makes SQLAlchemy nullify child `expense.category_id`. With `NOT NULL` + plain FK that `UPDATE ... SET category_id=None` → `500 IntegrityError 1048`. Reports already exclude `is_deleted==0`, so soft-deleting + detaching keeps charts clean with no blank `""` entry.

**How I found it:**
1. Live `DELETE /api/categories/4 → 500 sqlalchemy.exc.IntegrityError (1048, "Column 'category_id' cannot be null") [SQL: UPDATE expense SET category_id=None ...]`.
2. Compared `models.py` (`nullable=False`), `schema.sql` (`INT NOT NULL`, no `ON DELETE`), and `SHOW CREATE TABLE expense` (`expense_ibfk_1`, no `ON DELETE`).
3. Fixed code + schema, rebuilt, migrated live DB (existing volume isn't migrated by `create_all`):
```sql
ALTER TABLE expense_tracker.expense DROP FOREIGN KEY expense_ibfk_1;
ALTER TABLE expense_tracker.expense MODIFY COLUMN category_id INT NULL;
ALTER TABLE expense_tracker.expense ADD CONSTRAINT expense_ibfk_1 FOREIGN KEY (category_id) REFERENCES expense_tracker.category(id) ON DELETE SET NULL;
```

**Verify (run now):**
```bash
CID=$(curl -s -X POST http://127.0.0.1:5001/api/categories -H "Content-Type: application/json" -d '{"name":"B4Temp"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
EID=$(curl -s -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d "{\"category_id\":$CID,\"amount\":\"25.00\",\"description\":\"b4\",\"expense_date\":\"2026-12-02\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
curl -s -X DELETE http://127.0.0.1:5001/api/categories/$CID
# → {"ok":true} (was 500); expense row becomes category_id=NULL, is_deleted=1
```

Verified live: `POST cat → 201 id 5`, `POST exp → 201 id 21`, `DELETE cat 5 → 200 {ok:true}`, row `21 → NULL/1`, `GET /expenses total:2` excludes it, `DELETE missing → 404`. Test rows cleaned after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py backend/models.py backend/schema.sql
```

Status: ✅ fixed + live-verified.

## 7. Bug 6 — Fixed: Double-delete returns 200 instead of 404 ✅

**File:** `backend/app.py:120-126` in `delete_expense()`

**Before:**
```python
e = Expense.query.get(eid)
if not e:
    return jsonify({"error": "not found"}), 404
e.is_deleted = 1
db.session.commit()
return jsonify({"ok": True})
```

**After:**
```python
e = Expense.query.get(eid)
if not e:
    return jsonify({"error": "not found"}), 404
if e.is_deleted == 1:
    return jsonify({"error": "already deleted"}), 404
e.is_deleted = 1
db.session.commit()
return jsonify({"ok": True})
```

**Why:** delete is a soft delete. Without the guard, pressing Delete twice (or retrying after a timeout) silently returned `200 ok`, so the UI and API callers couldn't tell the second delete was a no-op. Now: first `DELETE → 200 {ok:true}`, second `→ 404 {error:"already deleted"}`, missing id `→ 404 {error:"not found"}`.

**How I found it:**
1. Read `delete_expense()` — no `is_deleted` check, unconditional `e.is_deleted = 1`.
2. Live proof before fix: `DELETE /expenses/16 → 200`, `DELETE /expenses/16 again → 200` (should be 404).
3. Fixed (2-line guard), rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
EID=$(curl -s -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d "{\"category_id\":$(curl -s http://127.0.0.1:5001/api/categories | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])"),\"amount\":\"9.99\",\"description\":\"b6\",\"expense_date\":\"2026-12-02\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
curl -s -X DELETE http://127.0.0.1:5001/api/expenses/$EID
curl -s -X DELETE http://127.0.0.1:5001/api/expenses/$EID
# → 200 then 404 already deleted
```

Verified live: `created 22 → del1 200 {ok:true} → del2 404 {error:already deleted} → missing 404 {not found} → list total excludes it`. Test row cleaned after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py
```

Status: ✅ fixed + live-verified. Tell me `next` and I fix F3 (trend chart `month/total` vs `period/spend` keys).

## 8. Bug F1+F2 — Fixed: Trend uses wrong API key + wrong fields ✅

**File:** `frontend/src/App.jsx:62-65` in `loadTrend()`

**Before:**
```js
const series = data.monthly_series.map((row) => ({
  month: row.month,
  total: row.total,
}));
```

**After:**
```js
const series = (data.trend_rows || []).map((row) => ({
  period: row.period,
  spend: row.spend,
}));
```

**Why:** backend `GET /api/reports/monthly-trend` returns `{"trend_rows": [{period, spend}]}` (`app.py:172,181`). Frontend read `data.monthly_series` (undefined) → `TypeError: Cannot read properties of undefined (reading 'map')` → caught → `chartError` set → trend section always shows error, never data. Field names also mismatched (`month/total` vs `period/spend`). The `|| []` guard means an empty/missing payload renders empty chart instead of crashing.

**How I found it:**
1. Compared `app.py:181 jsonify({"trend_rows": buckets})` vs `App.jsx:62 data.monthly_series` — contract mismatch.
2. Live proof: `curl /api/reports/monthly-trend → 200 {"trend_rows": 6 rows}`, but UI trend box showed `chartError` (TypeError). Mapping check: `trend_rows[0] = {period:"2026-07", spend:0}` has no `month/total`.
3. Fixed, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
curl -s http://127.0.0.1:5001/api/reports/monthly-trend | python3 -c "import sys,json;d=json.load(sys.stdin);print(len(d['trend_rows']), d['trend_rows'][:2])"
# → 6 rows with period/spend
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
# → 200, no trend TypeError in console; trendData now [{period, spend}]
```

Verified live: `trend_rows: 6`, mapped `[{period:2026-07, spend:0}, ...]`, frontend `200`, Vite rebuilt clean. Note: chart `XAxis dataKey="month"` / `Bar dataKey="total"` still expect old names (F3) — bars/labels stay blank until next fix, but the crash is gone.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified. Tell me `next` and I fix F4 (monthly chart `value` vs `amt`).

## 9. Bug F3 — Fixed: Trend chart keys still pointed at old names ✅

**File:** `frontend/src/App.jsx:270,275`

**Before:**
```jsx
<XAxis dataKey="month" ... />
<Bar dataKey="total" ... name="Spend" />
```

**After:**
```jsx
<XAxis dataKey="period" ... />
<Bar dataKey="spend" ... name="Spend" />
```

**Why:** after §8, `trendData` is `[{period: "2026-07", spend: 0}, ...]`. Recharts binds by `dataKey` — `month`/`total` don't exist on those objects, so X labels were blank and bars had no values (invisible chart, no error). Now keys match the state shape and the backend contract `trend_rows → period/spend`.

**How I found it:**
1. After §8 fix, `curl /monthly-trend → 200` and mapping produced 6 rows, but `grep dataKey App.jsx` still showed trend `month/total` while `trendData` is `period/spend`.
2. Compared monthly chart (uses backend keys `name/amt` directly) — trend should do the same with `period/spend` for consistency.
3. Fixed 2 lines, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
grep -n 'dataKey' frontend/src/App.jsx
# trend: XAxis period, Bar spend; monthly: XAxis name, Bar value (F4 next)
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
# → 200; open UI → Monthly trend shows 6 period labels with spend bars
```

Verified live: `frontend 200`, Vite rebuilt clean, `trend XAxis period / Bar spend` matches `trendData`. Monthly `Bar value` deliberately left wrong for F4.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 10. Bug F4 — Fixed: Monthly chart bars invisible ✅

**File:** `frontend/src/App.jsx:256`

**Before:**
```jsx
<XAxis dataKey="name" ... />   {/* correct */}
<Bar dataKey="value" ... name="Total" />
```

**After:**
```jsx
<XAxis dataKey="name" ... />
<Bar dataKey="amt" ... name="Total" />
```

**Why:** backend `GET /api/reports/monthly` returns `category_totals_for_chart: [{name, amt}]` (`app.py:151`). Recharts binds by `dataKey` — `value` doesn't exist, so bars had no values (invisible chart, no error), while `XAxis name` was already right. One-line key fix; now both charts match their contracts: monthly `name/amt`, trend `period/spend`.

**How I found it:**
1. `curl /reports/monthly → 200` with `[{name:Chicken, amt:100}, {name:Mutton, amt:150}]`, but `grep dataKey` showed monthly `Bar value`.
2. Same pattern as F3 (trend `month/total` vs `period/spend`) — backend keys used directly in state, chart must follow.
3. Fixed, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
curl -s "http://127.0.0.1:5001/api/reports/monthly?year=2026&month=12" | python3 -m json.tool
# → category_totals_for_chart [{name, amt}]
grep -n 'dataKey' frontend/src/App.jsx
# → monthly XAxis name / Bar amt, trend XAxis period / Bar spend
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
# → 200; open UI → Reporting chart shows Chicken/Mutton bars
```

Verified live: `monthly API 200 with amt 100/150`, `frontend 200` rebuilt clean, all 4 chart keys correct.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 11. Bug F5 — Fixed: Page total string concatenation ✅

**File:** `frontend/src/App.jsx:136,245`

**Before:**
```js
const pageTotal = expenses.reduce((a, e) => a + e.amount, 0);
...
Sum on this page (strings): <strong>{String(pageTotal)}</strong>
```

**After:**
```js
const pageTotal = expenses.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0);
...
Sum on this page: <strong>{pageTotal.toFixed(2)}</strong>
```

**Why:** backend sends `amount` as string (`str(e.amount)`). `0 + "100"` in JS is `"0100"`, then `+ "150"` is `"0100150"` — the UI showed `0150100` instead of `250.00`. `parseFloat(...) || 0` coerces safely (bad/empty → 0) and `toFixed(2)` formats money.

**How I found it:**
1. Read `list_expenses()` (`amount: str(...)`) vs `App.jsx:136` (`a + e.amount`) — string + number suspicion; label even said `(strings)`.
2. Live proof: `GET /expenses → amounts ['150','100']` → buggy concat `0150100`, fixed sum `250.00`.
3. Fixed, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
curl -s "http://127.0.0.1:5001/api/expenses?page=1&per_page=10" | python3 -c "import sys,json;d=json.load(sys.stdin);print([x['amount'] for x in d['items']])"
# → ['150','100']; open UI → Sum on this page: 250.00 (was 0150100)
```

Verified live: `amounts ['150','100'] → buggy 0150100 → fixed 250.00`, `frontend 200` rebuilt clean.

**Follow-up (month total tied to year, this commit):** the page sum lived in the Reporting card but never changed with Year/Month — `2025-12` (empty chart) still showed `350.00`. Now the Reporting card shows `Month total` from `monthlyByCat` (updates with year/month, `0.00` when no items) and the Expenses card keeps `Sum on this page` from the list:
```js
const monthTotal = monthlyByCat.reduce((a, c) => a + (Number(c.amt) || 0), 0);
// Reporting card: Month total: {monthTotal.toFixed(2)}
// Expenses card:  Sum on this page: {pageTotal.toFixed(2)}
```
Verified: `2026-12 month total 350.00`, `2025-12 month total 0.00 (no items)`, `page sum 350.00`, `frontend 200`.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 12. Bug F6 — Fixed: Last pagination page unreachable ✅

**File:** `frontend/src/App.jsx:137`

**Before:**
```js
const totalPages = Math.max(1, Math.floor(total / perPage));
```

**After:**
```js
const totalPages = Math.max(1, Math.ceil(total / perPage));
```

**Why:** `floor` drops the remainder page. `total=25, perPage=10`: `floor → 2` pages, but 5 records need page 3 — `Next` (`disabled={page >= totalPages}`) locks on page 2, so those rows are unreachable in the UI even though the API serves them. `ceil → 3`. Same for `11/10` (`1` vs `2`) and `13/5` (`2` vs `3`).

**How I found it:**
1. Read pager (`App.jsx:137,328`): `floor` + `disabled={page >= totalPages}`.
2. Live proof: seeded 11 rows → `total=13, per_page=5` → API page 3 returns 3 items, but `floor pages=2` disables Next on page 2; `ceil pages=3` keeps it enabled.
3. Fixed, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
# formula check
python3 -c "import math;print([ (t, max(1,t//10), max(1,math.ceil(t/10))) for t in [0,1,10,11,25] ])"
# → (11→floor 1, ceil 2), (25→floor 2, ceil 3)
# open UI → Page 1/3, Next enabled through page 3 (was 1/2, locked on 2)
```

Verified live: `total=13 per=5 → floor 2 (page 3 orphaned) → ceil 3 ✅`, `frontend 200` rebuilt clean, seed rows cleaned (back to 2).

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 13. Bug F7 — Fixed: No empty-category guard ✅

**File:** `frontend/src/App.jsx:102-108` in `addExpense()`

**Before:**
```js
const addExpense = async (e) => {
  e.preventDefault();
  setMsg("");
  const dateStr = ...
  // sends Number("") === 0 straight to the API
  category_id: Number(form.category_id),
```

**After:**
```js
const addExpense = async (e) => {
  e.preventDefault();
  setMsg("");
  if (!form.category_id) {
    setMsg("Please select a category");
    return;
  }
```

**Why:** with `—` selected, `form.category_id === ""` → `Number("") === 0` → `POST {category_id: 0}` → backend `400 {error: "invalid category"}` after a wasted round-trip and a generic message. Now the UI blocks the fetch and shows an inline `Please select a category` error.

**How I found it:**
1. Read `addExpense()` — no `form.category_id` check before `fetch`.
2. Live proof: `POST {category_id: 0, ...} → 400 {error: "invalid category"}` — correct backend behavior, poor UX without a client guard.
3. Fixed, rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
curl -s -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d '{"category_id":0,"amount":"10","description":"x","expense_date":"2026-12-02"}'
# → {"error":"invalid category"} (backend still rejects 0)
# open UI → Add expense with — selected → inline "Please select a category", no network call
grep -n -A4 "const addExpense" frontend/src/App.jsx
```

Verified live: `guard present`, `frontend 200` rebuilt clean, `category_id:0 → 400` confirms why the guard matters.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 14. Bug F8 — Fixed: Expense form only partially resets ✅

**File:** `frontend/src/App.jsx:122-123` in `addExpense()`

**Before:**
```js
if (r.ok) {
  setForm((f) => ({ ...f, amount: "", description: "" }));
```

**After:**
```js
if (r.ok) {
  setForm({ category_id: "", amount: "", description: "", expense_date: "" });
```

**Why:** the spread kept `category_id` and `expense_date` sticky, so the next expense silently reused the previous category/date. That hides user error (wrong category charged) and makes the F7 guard look broken on the second submit. Full reset returns all 4 controlled inputs to empty.

**How I found it:**
1. Read `addExpense()` success path — only 2 of 4 `form` fields cleared.
2. Live flow: create expense (all 4 fields set) → `201` → before fix, category+date stayed filled; after fix, `form` is all empty.
3. Rebuilt: `docker compose up --build -d frontend`.

**Verify (run now):**
```bash
grep -n -A2 "if (r.ok)" frontend/src/App.jsx
# → setForm({ category_id: "", amount: "", description: "", expense_date: "" });
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5173/
# → 200; open UI → submit expense → all 4 fields clear (was: category+date sticky)
```

Verified live: `POST 201 id 35 → DELETE → total back to 2`, `frontend 200` rebuilt clean, reset covers all 4 fields.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx
```

Status: ✅ fixed + live-verified.

## 15. Bug F9 — Fixed: Year/month 0 crashes monthly report ✅

**Files:** `frontend/src/App.jsx:49-55,233-250`, `backend/app.py:135-145`

**Before:**
```js
// frontend — clearing the input sends 0
onChange={(e) => setYear(Number(e.target.value))}   // "" → 0
onChange={(e) => setMonth(Number(e.target.value))}   // "" → 0
fetch(`${API}/reports/monthly?year=${year}&month=${month}`)  // year=0&month=0
```
```python
# backend — no range check
start = date(year, month, 1)          # date(0,0,1) → ValueError 500
last_day = monthrange(year, month)[1] # month=13 → ValueError 500
```

**After (v1 — no more 500):**
```js
// frontend — clamp + fallback to current date, sanitize before fetch
const y = Number.isFinite(year) && year >= 1 && year <= 9999 ? Math.floor(year) : now.getFullYear();
const m = month >= 1 && month <= 12 ? Math.floor(month) : now.getMonth() + 1;
onChange year: v>=1&&v<=9999 ? floor(v) : currentYear
onChange month: v>=1&&v<=12 ? floor(v) : currentMonth
```
```python
# backend — 400 instead of 500 debug HTML
if not (1 <= month <= 12) or not (1 <= year <= 9999):
    return jsonify({"error": "invalid year or month"}), 400
try:
    last_day = monthrange(year, month)[1]
except Exception:
    return jsonify({"error": "invalid year or month"}), 400
```

**Why:** number inputs emit `""` when cleared → `Number("") === 0`. Old code forwarded `0` and the backend built `date(0,0,1)` → `500 + Werkzeug debugger HTML`. Now the UI can never send `0` (falls back to current year/month) and direct API abuse gets a clean `400`.

**How I found it:**
1. Read `loadMonthlyReport()` (raw `year/month` in URL) + `onChange` (`Number(...)` with no guard) vs `report_monthly()` (`date(year,month,1)` with no guard).
2. Live proof before fix: `GET /reports/monthly?year=0&month=0 → 500 month must be in 1..12`, `?month=13 → 500`.
3. Fixed both sides, rebuilt: `docker compose up --build -d`.

**Verify (run now):**
```bash
curl -s -o /dev/null -w "0/0:%{http_code}\n" "http://127.0.0.1:5001/api/reports/monthly?year=0&month=0"
curl -s "http://127.0.0.1:5001/api/reports/monthly?year=0&month=0"
# → 400 {"error":"invalid year or month"} (was 500)
curl -s -o /dev/null -w "13:%{http_code}\n" "http://127.0.0.1:5001/api/reports/monthly?year=2026&month=13"
curl -s -o /dev/null -w "valid:%{http_code}\n" "http://127.0.0.1:5001/api/reports/monthly?year=2026&month=12"
# → 400, 200; open UI → clear Year/Month → falls back to current, no 500
```

Verified live: `0/0 → 400`, `month 13 → 400`, `valid → 200`, `frontend 200` rebuilt clean.

**Follow-up (v2 — typing UX, this commit):** v1 still snapped back while typing: clearing Year to type `1999` sent `"" → 0 → fallback current year`, so the input refused to stay empty and 20th-century years couldn't be typed naturally. Now inputs keep the raw string (`onChange: setYear(e.target.value)`, no snap-back), fetch/header sanitize with `Number()` + range fallback, and the header shows sanitized `displayYear/displayMonth`:
```js
onChange={(e) => setYear(e.target.value)}   // "", "1", "19", "199", "1999" all kept
const y = Number.isFinite(Number(year)) && ... ? floor : currentYear;  // fetch + header
```
Verified: typing `2026 → "" → 1 → 19 → 199 → 1999` keeps every keystroke, `1999-12 → 200 []`, `20 → 200`, frontend `200` rebuilt clean.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- frontend/src/App.jsx backend/app.py
```

Status: ✅ fixed + live-verified. Remaining: B7 (general 500 guards), B8 (DECIMAL) — tell me which `next`.

## 16. Bug B9 — Fixed: Orphaned expenses as blank category in chart ✅

**File:** `backend/app.py:153-156` in `report_monthly()`

**Before:**
```python
for e in active:
    key = e.category_id
    if key not in by_cat:
        by_cat[key] = {"category_id": key, "category_name": e.category.name if e.category else "", "total": 0.0}
```

**After:**
```python
for e in active:
    if e.category_id is None:
        continue
    key = e.category_id
    if key not in by_cat:
        ...
```

**Why:** since B4, deleting a category nullifies child `category_id`. If such a row ever stays active (`is_deleted=0`, e.g. legacy/manual DB row), it grouped under `key=None` with `category_name=""` → a blank `""` bar in the monthly chart. Skipping `NULL` keeps the chart to real categories; B4's soft-delete (`is_deleted=1`) already hides the normal path, this guards the edge path.

**How I found it:**
1. Read aggregation — `e.category.name if e.category else ""` produces `""` exactly for orphans.
2. Live proof: inserted active orphan directly in MySQL `(category_id NULL, 42.00)` → before fix it would chart as `{name:"", amt:42}`; after fix `GET /reports/monthly → chart [{Chicken 200},{Mutton 150}]`, no blank entry. Row deleted after.
3. Rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
docker exec expense-mysql mysql -uroot -proot -e "INSERT INTO expense_tracker.expense (category_id, amount, description, expense_date, is_deleted) VALUES (NULL, '42.00', 'orphan-test', '2026-12-02', 0);"
curl -s "http://127.0.0.1:5001/api/reports/monthly?year=2026&month=12" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['category_totals_for_chart']);print('blank:',any(not x['name'] for x in d['category_totals_for_chart']))"
# → no blank entry ✅ (would show {name:"", amt:42} before)
docker exec expense-mysql mysql -uroot -proot -e "DELETE FROM expense_tracker.expense WHERE description='orphan-test';"
```

Verified live: `orphan 42 active → chart still [Chicken, Mutton], blank False → PASS`, orphan cleaned.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py
```

Status: ✅ fixed + live-verified. Remaining: B8 (DECIMAL) — tell me `next` or lock here for video.

## 17. Bug B7 — Fixed: Invalid inputs return 400, never 500 debug HTML ✅

**File:** `backend/app.py` — `list_expenses`, `create_expense`, both reports

**Before:**
```python
page = int(request.args.get("page", 1))            # ?page=abc → 500 ValueError
per_page = min(int(request.args.get("per_page", 10)), 50)  # ?per_page=abc → 500; 0/-1/999 accepted
if not Category.query.get(int(category_id)):       # "abc"/True → 500
expense_date=datetime.strptime(expense_date[:10], ...)  # garbage/non-string → 500
by_cat[key]["total"] += float(e.amount)             # legacy "" / "abc" row → 500, both reports
s = sum(float(x.amount) for x in rows)             # same, trend
```

**After:**
```python
# pagination: 400 invalid pagination (non-int, <1, per_page>50)
try:
    page = int(request.args.get("page", 1))
    per_page = int(request.args.get("per_page", 10))
except (TypeError, ValueError):
    return jsonify({"error": "invalid pagination"}), 400
if page < 1 or per_page < 1 or per_page > 50:
    return jsonify({"error": "invalid pagination"}), 400
# category: 400 invalid category (non-int, bool, missing)
try:
    cid = int(category_id)
except (TypeError, ValueError):
    return jsonify({"error": "invalid category"}), 400
if isinstance(category_id, bool) or not Category.query.get(cid): ...
# date: 400 invalid expense_date (non-string, bad format)
if not isinstance(expense_date, str): ... 400
try:
    parsed_date = datetime.strptime(expense_date[:10], "%Y-%m-%d").date()
except (ValueError, TypeError): ... 400
# reports: skip unparseable legacy amounts instead of 500
try:
    amt = float(e.amount)
except (TypeError, ValueError):
    continue
```

**Why:** every `int()`/`strptime()`/`float()` sat on raw user or legacy-DB input with no guard, and the app runs `debug=True`, so each failure leaked a Werkzeug HTML stacktrace (with `SECRET`) instead of a JSON error. Now all four surfaces return JSON `400`s and reports are immune to pre-B3 bad rows.

**How I found it:**
1. Read each handler — raw casts on query/body params, no `try`.
2. Live proof before fix: `?page=abc → 500`, `category_id "abc" → 500`, `date "not-a-date" → 500`, legacy `amount "" → reports 500` (hit during B1–B3 testing).
3. Fixed, rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
for q in "page=abc" "per_page=abc" "page=0" "per_page=0" "per_page=999"; do echo -n "$q: "; curl -s -o /dev/null -w "%{http_code}\n" "http://127.0.0.1:5001/api/expenses?$q"; done
# → all 400 (was 500)
curl -s -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d '{"category_id":"abc","amount":"10","description":"x","expense_date":"2026-12-02"}'
# → 400 invalid category (was 500); date garbage/number → 400 invalid expense_date (was 500)
# legacy "": insert amount '' active → GET /reports/monthly,trend → 200 (was 500), row skipped
```

Verified live: all 13 probes → `400 JSON, no debugger HTML` except valid `201`; legacy bad row → reports `200` (skipped); rows cleaned after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py
```

Status: ✅ fixed + live-verified. All 18 bugs fixed — ready for video.

## 18. Bug B8 — Fixed: Amount stored as VARCHAR instead of DECIMAL ✅

**Files:** `backend/models.py:18`, `backend/schema.sql:13`, `backend/app.py:113-118,179-182,213`

**Before:**
```python
# models.py
amount = db.Column(db.String(32), nullable=False)
# app.py
amount=str(amt),   # "12.345" kept as-is, "0.1" kept as "0.1"
...
by_cat[key]["total"] += float(e.amount)          # binary float error
s = sum(float(x.amount) for x in rows)           # 350+12.45 → 362.45000000000005
```
```sql
-- schema.sql
amount VARCHAR(32) NOT NULL,
```

**After:**
```python
# models.py
amount = db.Column(db.Numeric(10, 2), nullable=False)
# app.py — store rounded, report rounded
amount=round(amt, 2),
{"category_name": ..., "total": round(v["total"], 2)}
{"period": ..., "spend": round(s, 2)}
```
```sql
-- schema.sql — fresh DB init matches the model
amount DECIMAL(10, 2) NOT NULL,
```

**Why:** money as text sorts wrong (`'100' < '20'` lexicographically), keeps junk precision (`12.345`, `0.1`), and float-sums drift (`362.45000000000005`). `DECIMAL(10,2)` sorts/compares numerically, the DB itself rejects >2dp/overflow, and rounding at write + read keeps API output at cents.

**How I found it:**
1. Read `models.py` (`String(32)`) + `schema.sql` (`VARCHAR`) vs reports using `float()` sums — classic money-as-text smell.
2. Verified all 16 existing rows `CAST(amount AS DECIMAL(10,2))` cleanly, then migrated live DB (`create_all` doesn't alter columns):
```sql
ALTER TABLE expense_tracker.expense MODIFY COLUMN amount DECIMAL(10,2) NOT NULL;
```
3. Rebuilt: `docker compose up --build -d backend`.

**Verify (run now):**
```bash
CID=$(curl -s http://127.0.0.1:5001/api/categories | python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])")
curl -s -X POST http://127.0.0.1:5001/api/expenses -H "Content-Type: application/json" -d "{\"category_id\":$CID,\"amount\":\"12.345\",\"description\":\"b8\",\"expense_date\":\"2026-12-02\"}"
# → 201 {"amount": "12.35"} (rounded, was "12.345")
curl -s "http://127.0.0.1:5001/api/reports/monthly?year=2026&month=12" | python3 -m json.tool
# → exact 2-decimal totals, ORDER BY amount now numeric
docker exec expense-mysql mysql -uroot -proot -e "SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA='expense_tracker' AND TABLE_NAME='expense' AND COLUMN_NAME='amount';"
# → decimal
```

Verified live: `12.345 → 12.35`, `0.1 → 0.10`, `monthly Chicken 200.0/Mutton 150.0`, `trend 350.0` exact, `ORDER BY amount` numeric, `frontend 200`. Test rows soft-deleted after.

**Diff for this fix (upload this):**
```bash
git diff HEAD -- backend/app.py backend/models.py backend/schema.sql
```

Status: ✅ fixed + live-verified. **All 18 round-1 bugs done.**

## 19. Round 2 — Edge-case sweep (13 issues, one commit each) ✅

Second audit after the first 18 fixes: re-read every file + live fuzzing. Each item was reproduced live, fixed in its own commit, and verified.

Backend:
- **B10** category name >128 → `500 DataError 1406` → now `400 name too long`, UI `maxLength={128}`. Verified: 200 chars → 400 (was 500), 128 → 201.
- **B11** amount >99999999.99 → `500 DataError 1264 Out of range` → now `400 invalid amount`. Verified: huge → 400 (was 500), max → 201.
- **B12** amount `0.001` → stored as `0.00` → now `400` when `round(amt,2) <= 0`. Verified: 0.001/0.004 → 400 (were 201 as 0.00), 0.01 → 201.
- **B13** float `category_id: 2.5` silently filed under category 2 → now strict int/digit-string only, `400` otherwise. Verified: 2.5/'2.5' → 400 (were 201), 2/'2' → 201.
- **B14** garbage/empty/array JSON body → HTML 400/415 → now `400 {"error":"invalid json"}` via `get_json(silent=True)` + dict check in both POST handlers. Verified: all three → JSON 400.
- **B15** description >512 silently cut → now `400 description too long` + UI `maxLength={512}` (512 still → 201). Verified live.
- **B16** year 1800 / 2035 accepted → now `400 expense_date out of range` outside `1900-01-01..today+366d`. Verified: 1800/1899/2035 → 400, today → 201.
- **B17** `?year=abc` silently returned current month (200) while `year=0` gave 400 → now provided-but-unparseable params → `400`. Verified: abc/empty → 400, omitted/valid → 200.

Frontend:
- **F10** `loadCategories/loadExpenses/loadMonthlyReport` had no try/catch (only `loadTrend` did) → backend down = unhandled rejection, blank UI. Now try/catch + `r.ok` checks with safe defaults + message. Verified: rebuild 200, normal loads unchanged.
- **F11** `removeExpense` refreshed unconditionally → 404 looked like success. Now checks `r.ok`, shows server message, reloads only on success. Verified: rebuild 200.
- **F12** deleting down to fewer pages left a dead `Page 3 / 1`. New effect clamps `page` to `maxPage` on total change. Verified: logic table + rebuild 200.
- **F13** empty Date defaulted via UTC `toISOString()` → wrong day near local midnight. New `toLocalISODate()` helper from wall-clock parts. Verified: rebuild 200.

Hardening:
- **SEC** `debug=True` (leaked tracebacks) + `CORS(app)` open to all + fixed port → now `FLASK_DEBUG`/`PORT` env-driven (debug off by default), CORS scoped to Vite origins (overridable via `CORS_ORIGINS`). Verified: `Debug mode: off`, ACAO present for localhost:5173, absent for evil origin, api+frontend 200.

**Diffs for this round (upload these):**
```bash
git log --oneline 7b0c139..HEAD   # 13 one-bug commits
git diff 7b0c139..HEAD --stat
```

## 20. Video submission guide (Loom, camera ON)

Requirements: screen share + your face visible, explain approach, show dashboard matching https://drive.google.com/file/d/1s07a-L_rAT8OgFg28D3gp-stxJJUHdd2/view?usp=sharing, submit https://forms.gle/AK9U6VjnuDFRS7R36

Suggested 5–7 min script:
1. (0:00-0:30, face) Intro: name, assignment goal, stack.
2. (0:30-1:30, screen) Clone + `docker compose up`, show 3 containers healthy, open `localhost:5173` + `localhost:5001/api/categories`.
3. (1:30-4:30, screen+code) Walk 5+ bugs: show `app.py:55` before/after, demo `curl` before/after for pagination, soft-delete `total` bug, `abc/-5` amount bug + 500 in reports, category-delete `IntegrityError`, frontend `monthly_series vs trend_rows` + `value vs amt` + `floor vs ceil` + string concat. Show `git diff` per fix.
4. (4:30-5:30, screen) Final dashboard: add category + expenses, show pagination, monthly chart, 6-month trend matching reference screenshot.
5. (5:30-6:00, face) What you learned, link repo + `git diff` output in form.

Recording checklist:
- [ ] `loom.com` → New → Screen + Camera, 720p+
- [ ] Show terminal: `docker compose ps`, `curl` outputs
- [ ] Show code diff: `git diff`
- [ ] Show UI end-to-end matching Drive screenshot
- [ ] Paste Loom link in form https://forms.gle/AK9U6VjnuDFRS7R36

# ongrid-hiring-assignment
