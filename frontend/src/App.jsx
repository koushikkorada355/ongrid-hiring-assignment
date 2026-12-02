import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

const API = "/api";

const toLocalISODate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;

function App() {
  const [categories, setCategories] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [page, setPage] = useState(1);
  const [perPage] = useState(10);
  const [total, setTotal] = useState(0);
  const [monthlyByCat, setMonthlyByCat] = useState([]);
  const [trendData, setTrendData] = useState([]);
  const [chartError, setChartError] = useState(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [form, setForm] = useState({
    category_id: "",
    amount: "",
    description: "",
    expense_date: "",
  });
  const [catName, setCatName] = useState("");
  const [msg, setMsg] = useState("");

  const loadCategories = useCallback(async () => {
    try {
      const r = await fetch(`${API}/categories`);
      if (!r.ok) throw new Error(`Categories ${r.status}`);
      const data = await r.json();
      setCategories(Array.isArray(data) ? data : []);
    } catch (e) {
      setCategories([]);
      setMsg("Failed to load categories");
    }
  }, []);

  const loadExpenses = useCallback(async () => {
    try {
      const r = await fetch(
        `${API}/expenses?page=${page}&per_page=${perPage}`
      );
      if (!r.ok) throw new Error(`Expenses ${r.status}`);
      const data = await r.json();
      setExpenses(data.items || []);
      setTotal(data.total || 0);
    } catch (e) {
      setExpenses([]);
      setTotal(0);
      setMsg("Failed to load expenses");
    }
  }, [page, perPage]);

  const loadMonthlyReport = useCallback(async () => {
    try {
      const now = new Date();
      const yn = Number(year);
      const mn = Number(month);
      const y = Number.isFinite(yn) && yn >= 1 && yn <= 9999 ? Math.floor(yn) : now.getFullYear();
      const m = Number.isFinite(mn) && mn >= 1 && mn <= 12 ? Math.floor(mn) : now.getMonth() + 1;
      const r = await fetch(
        `${API}/reports/monthly?year=${y}&month=${m}`
      );
      if (!r.ok) throw new Error(`Report ${r.status}`);
      const data = await r.json();
      setMonthlyByCat(data.category_totals_for_chart || []);
    } catch (e) {
      setMonthlyByCat([]);
      setMsg("Failed to load monthly report");
    }
  }, [year, month]);

  const loadTrend = useCallback(async () => {
    setChartError(null);
    try {
      const r = await fetch(`${API}/reports/monthly-trend`);
      const data = await r.json();
      const series = (data.trend_rows || []).map((row) => ({
        period: row.period,
        spend: row.spend,
      }));
      setTrendData(series);
    } catch (e) {
      setChartError(String(e.message || e));
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);
  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);
  useEffect(() => {
    loadMonthlyReport();
  }, [loadMonthlyReport]);
  useEffect(() => {
    loadTrend();
  }, [loadTrend]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(total / perPage));
    if (page > maxPage) setPage(maxPage);
  }, [page, total, perPage]);

  const addCategory = async (e) => {
    e.preventDefault();
    setMsg("");
    const r = await fetch(`${API}/categories`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: catName }),
    });
    if (r.ok) {
      setCatName("");
      loadCategories();
    } else {
      const j = await r.json().catch(() => ({}));
      setMsg(j.error || "Failed");
    }
  };

  const addExpense = async (e) => {
    e.preventDefault();
    setMsg("");
    if (!form.category_id) {
      setMsg("Please select a category");
      return;
    }
    const dateStr = form.expense_date || toLocalISODate(new Date());
    const r = await fetch(`${API}/expenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category_id: Number(form.category_id),
        amount: form.amount,
        description: form.description,
        expense_date: dateStr,
      }),
    });
    if (r.ok) {
      setForm({ category_id: "", amount: "", description: "", expense_date: "" });
      loadExpenses();
      loadMonthlyReport();
      loadTrend();
    } else {
      const j = await r.json().catch(() => ({}));
      setMsg(j.error || "Failed");
    }
  };

  const removeExpense = async (id) => {
    setMsg("");
    try {
      const r = await fetch(`${API}/expenses/${id}`, { method: "DELETE" });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setMsg(j.error || "Delete failed");
        return;
      }
    } catch (e) {
      setMsg("Delete failed");
      return;
    }
    loadExpenses();
    loadMonthlyReport();
    loadTrend();
  };

  const pageTotal = expenses.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0);
  const monthTotal = monthlyByCat.reduce((a, c) => a + (Number(c.amt) || 0), 0);
  const totalPages = Math.max(1, Math.ceil(total / perPage));

  const _yn = Number(year);
  const _mn = Number(month);
  const nowYM = new Date();
  const displayYear = Number.isFinite(_yn) && _yn >= 1 && _yn <= 9999 ? Math.floor(_yn) : nowYM.getFullYear();
  const displayMonth = Number.isFinite(_mn) && _mn >= 1 && _mn <= 12 ? Math.floor(_mn) : nowYM.getMonth() + 1;

  return (
    <>
      <h1>Personal expense tracker</h1>

      <div className="card">
        <h2>Categories</h2>
        <form onSubmit={addCategory} className="row">
          <div>
            <label>Name</label>
            <input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Food"
              maxLength={128}
            />
          </div>
          <button type="submit">Add category</button>
        </form>
        <p className="muted">
          {categories.map((c) => c.name).join(", ") || "No categories yet."}
        </p>
      </div>

      <div className="card">
        <h2>Add expense</h2>
        <form onSubmit={addExpense}>
          <div className="row">
            <div>
              <label>Category</label>
              <select
                value={form.category_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category_id: e.target.value }))
                }
              >
                <option value="">—</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Amount</label>
              <input
                type="text"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) =>
                  setForm((f) => ({ ...f, amount: e.target.value }))
                }
                placeholder="12.50"
              />
            </div>
            <div>
              <label>Date</label>
              <input
                type="date"
                value={form.expense_date}
                onChange={(e) =>
                  setForm((f) => ({ ...f, expense_date: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="row">
            <div style={{ flex: 1, maxWidth: "100%" }}>
              <label>Description</label>
              <input
                style={{ maxWidth: "100%" }}
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
                placeholder="Optional"
                maxLength={512}
              />
            </div>
            <button type="submit">Add expense</button>
          </div>
        </form>
        {msg && <div className="error">{msg}</div>}
      </div>

      <div className="card">
        <h2>Reporting — {displayYear}-{String(displayMonth).padStart(2, "0")}</h2>
        <div className="row">
          <div>
            <label>Year</label>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </div>
          <div>
            <label>Month</label>
            <input
              type="number"
              min={1}
              max={12}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
        </div>
        <p className="muted">
          Month total: <strong>{monthTotal.toFixed(2)}</strong>
        </p>
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyByCat} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#38444d" />
              <XAxis dataKey="name" stroke="#8b98a5" />
              <YAxis stroke="#8b98a5" />
              <Tooltip
                contentStyle={{ background: "#1a1f26", border: "1px solid #38444d" }}
              />
              <Bar dataKey="amt" fill="#1d9bf0" name="Total" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h2>Monthly trend (6 months)</h2>
        {chartError && <div className="error">{chartError}</div>}
        {!chartError && (
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#38444d" />
                <XAxis dataKey="period" stroke="#8b98a5" />
                <YAxis stroke="#8b98a5" />
                <Tooltip
                  contentStyle={{ background: "#1a1f26", border: "1px solid #38444d" }}
                />
                <Bar dataKey="spend" fill="#7856ff" name="Spend" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Expenses (paginated)</h2>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Amount</th>
              <th>Note</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id}>
                <td>{e.expense_date}</td>
                <td>{e.category_name}</td>
                <td>{e.amount}</td>
                <td>{e.description}</td>
                <td>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => removeExpense(e.id)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">
          Sum on this page: <strong>{pageTotal.toFixed(2)}</strong>
        </p>
        <div className="pager">
          <button
            type="button"
            className="ghost"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Prev
          </button>
          <span className="muted">
            Page {page} / {totalPages} (total {total})
          </span>
          <button
            type="button"
            className="ghost"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </>
  );
}

export default App;
