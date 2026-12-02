"""
Expense Tracker API — Flask + MySQL.
"""
from datetime import datetime, date, timedelta
from calendar import monthrange
import math
import os

from flask import Flask, jsonify, request
from flask_cors import CORS

from config import Config
from models import db, Category, Expense


def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    db.init_app(app)
    cors_origins = [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if o.strip()
    ]
    CORS(app, resources={r"/api/*": {"origins": cors_origins}})

    with app.app_context():
        db.create_all()

    @app.route("/api/categories", methods=["GET"])
    def list_categories():
        rows = Category.query.order_by(Category.name).all()
        return jsonify([{"id": c.id, "name": c.name} for c in rows])

    @app.route("/api/categories", methods=["POST"])
    def create_category():
        data = request.get_json(silent=True)
        if data is None:
            return jsonify({"error": "invalid json"}), 400
        if not isinstance(data, dict):
            return jsonify({"error": "invalid json"}), 400
        name = (data.get("name") or "").strip()
        if not name:
            return jsonify({"error": "name required"}), 400
        if len(name) > 128:
            return jsonify({"error": "name too long (max 128)"}), 400
        if Category.query.filter_by(name=name).first():
            return jsonify({"error": "exists"}), 409
        c = Category(name=name)
        db.session.add(c)
        db.session.commit()
        return jsonify({"id": c.id, "name": c.name}), 201

    @app.route("/api/categories/<int:cid>", methods=["DELETE"])
    def delete_category(cid):
        c = Category.query.get(cid)
        if not c:
            return jsonify({"error": "not found"}), 404
        Expense.query.filter_by(category_id=cid).update({"is_deleted": 1, "category_id": None})
        db.session.delete(c)
        db.session.commit()
        return jsonify({"ok": True})

    @app.route("/api/expenses", methods=["GET"])
    def list_expenses():
        try:
            page = int(request.args.get("page", 1))
            per_page = int(request.args.get("per_page", 10))
        except (TypeError, ValueError):
            return jsonify({"error": "invalid pagination"}), 400
        if page < 1 or per_page < 1 or per_page > 50:
            return jsonify({"error": "invalid pagination"}), 400
        offset = (page - 1) * per_page
        q = Expense.query.filter(Expense.is_deleted == 0)
        rows = q.order_by(Expense.expense_date.desc(), Expense.id.desc()).offset(offset).limit(per_page).all()
        total = Expense.query.filter(Expense.is_deleted == 0).count()
        return jsonify(
            {
                "items": [
                    {
                        "id": e.id,
                        "category_id": e.category_id,
                        "category_name": e.category.name if e.category else "",
                        "amount": str(e.amount),
                        "description": e.description or "",
                        "expense_date": e.expense_date.isoformat() if e.expense_date else None,
                    }
                    for e in rows
                ],
                "page": page,
                "per_page": per_page,
                "total": total,
            }
        )

    @app.route("/api/expenses", methods=["POST"])
    def create_expense():
        data = request.get_json(silent=True)
        if data is None:
            return jsonify({"error": "invalid json"}), 400
        if not isinstance(data, dict):
            return jsonify({"error": "invalid json"}), 400
        category_id = data.get("category_id")
        amount = data.get("amount")
        description = data.get("description") or ""
        expense_date = data.get("expense_date")
        if category_id is None or amount is None or not expense_date:
            return jsonify({"error": "category_id, amount, expense_date required"}), 400
        if isinstance(amount, bool) or (isinstance(amount, str) and not amount.strip()):
            return jsonify({"error": "invalid amount"}), 400
        try:
            amt = float(amount)
        except (TypeError, ValueError):
            return jsonify({"error": "invalid amount"}), 400
        if not math.isfinite(amt) or amt <= 0 or amt > 99999999.99:
            return jsonify({"error": "invalid amount"}), 400
        if round(amt, 2) <= 0:
            return jsonify({"error": "invalid amount"}), 400
        if isinstance(category_id, bool):
            return jsonify({"error": "invalid category"}), 400
        if isinstance(category_id, int):
            cid = category_id
        elif isinstance(category_id, str) and category_id.isdigit():
            cid = int(category_id)
        else:
            return jsonify({"error": "invalid category"}), 400
        if not Category.query.get(cid):
            return jsonify({"error": "invalid category"}), 400
        if not isinstance(expense_date, str):
            return jsonify({"error": "invalid expense_date"}), 400
        if len(str(description)) > 512:
            return jsonify({"error": "description too long (max 512)"}), 400
        try:
            parsed_date = datetime.strptime(expense_date[:10], "%Y-%m-%d").date()
        except (ValueError, TypeError):
            return jsonify({"error": "invalid expense_date"}), 400
        today = datetime.utcnow().date()
        if parsed_date < date(1900, 1, 1) or parsed_date > today + timedelta(days=366):
            return jsonify({"error": "expense_date out of range"}), 400
        e = Expense(
            category_id=cid,
            amount=round(amt, 2),
            description=str(description)[:512],
            expense_date=parsed_date,
        )
        db.session.add(e)
        db.session.commit()
        return (
            jsonify(
                {
                    "id": e.id,
                    "category_id": e.category_id,
                    "amount": str(e.amount),
                    "description": e.description,
                    "expense_date": e.expense_date.isoformat(),
                }
            ),
            201,
        )

    @app.route("/api/expenses/<int:eid>", methods=["DELETE"])
    def delete_expense(eid):
        e = Expense.query.get(eid)
        if not e:
            return jsonify({"error": "not found"}), 404
        if e.is_deleted == 1:
            return jsonify({"error": "already deleted"}), 404
        e.is_deleted = 1
        db.session.commit()
        return jsonify({"ok": True})

    @app.route("/api/reports/monthly", methods=["GET"])
    def report_monthly():
        year = request.args.get("year", type=int)
        month = request.args.get("month", type=int)
        if ("year" in request.args and year is None) or ("month" in request.args and month is None):
            return jsonify({"error": "invalid year or month"}), 400
        today = datetime.utcnow().date()
        if year is None:
            year = today.year
        if month is None:
            month = today.month
        if not (1 <= month <= 12) or not (1 <= year <= 9999):
            return jsonify({"error": "invalid year or month"}), 400
        try:
            last_day = monthrange(year, month)[1]
        except Exception:
            return jsonify({"error": "invalid year or month"}), 400
        start = date(year, month, 1)
        end = date(year, month, last_day)
        active = Expense.query.filter(
            Expense.expense_date >= start,
            Expense.expense_date <= end,
            Expense.is_deleted == 0,
        ).all()
        by_cat = {}
        for e in active:
            if e.category_id is None:
                continue
            try:
                amt = float(e.amount)
            except (TypeError, ValueError):
                continue
            key = e.category_id
            if key not in by_cat:
                by_cat[key] = {"category_id": key, "category_name": e.category.name if e.category else "", "total": 0.0}
            by_cat[key]["total"] += amt
        series = [
            {"category_name": v["category_name"], "total": round(v["total"], 2)}
            for v in by_cat.values()
        ]
        return jsonify(
            {
                "year": year,
                "month": month,
                "by_category": series,
                "category_totals_for_chart": [{"name": x["category_name"], "amt": x["total"]} for x in series],
            }
        )

    @app.route("/api/reports/monthly-trend", methods=["GET"])
    def report_monthly_trend():
        now = datetime.utcnow().date()
        buckets = []
        for i in range(5, -1, -1):
            total_months = now.year * 12 + now.month - 1 - i
            y, m = total_months // 12, total_months % 12 + 1
            start = date(y, m, 1)
            last = monthrange(y, m)[1]
            ed = date(y, m, last)
            rows = Expense.query.filter(
                Expense.expense_date >= start,
                Expense.expense_date <= ed,
                Expense.is_deleted == 0,
            ).all()
            s = 0.0
            for x in rows:
                try:
                    s += float(x.amount)
                except (TypeError, ValueError):
                    continue
            buckets.append({"period": f"{y}-{m:02d}", "spend": round(s, 2)})
        return jsonify({"trend_rows": buckets})

    return app


app = create_app()

if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.getenv("PORT", "5001")),
        debug=os.getenv("FLASK_DEBUG", "0") == "1",
    )
