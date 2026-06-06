from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
import uuid
from db.database import get_db
from auth import get_current_user

router = APIRouter(prefix="/api/transactions", tags=["transactions"])

class SendData(BaseModel):
    receiver_username: str
    amount: float
    description: Optional[str] = ""

@router.post("/send")
def send_money(data: SendData, user_id: str = Depends(get_current_user)):
    if data.amount <= 0:
        raise HTTPException(status_code=400, detail="Suma trebuie sa fie pozitiva")

    conn = get_db()
    try:
        receiver = conn.execute(
            "SELECT id FROM users WHERE username=?", (data.receiver_username,)
        ).fetchone()
        if not receiver:
            raise HTTPException(status_code=404, detail="Utilizatorul nu exista")
        if receiver["id"] == user_id:
            raise HTTPException(status_code=400, detail="Nu poti trimite tie insuti")

        sender_wallet = conn.execute(
            "SELECT balance FROM wallets WHERE user_id=?", (user_id,)
        ).fetchone()
        if sender_wallet["balance"] < data.amount:
            raise HTTPException(status_code=400, detail="Fonduri insuficiente")

        tx_id = str(uuid.uuid4())

        # Tranzactie atomica - ori se face tot, ori nimic
        conn.execute("BEGIN")
        conn.execute(
            "UPDATE wallets SET balance = balance - ?, updated_at = CURRENT_TIMESTAMP WHERE user_id=?",
            (data.amount, user_id)
        )
        conn.execute(
            "UPDATE wallets SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id=?",
            (data.amount, receiver["id"])
        )
        conn.execute(
            "INSERT INTO transactions (id, sender_id, receiver_id, amount, description) VALUES (?,?,?,?,?)",
            (tx_id, user_id, receiver["id"], data.amount, data.description)
        )
        conn.execute("COMMIT")

        return {"success": True, "transaction_id": tx_id, "amount": data.amount}
    except HTTPException:
        conn.execute("ROLLBACK")
        raise
    except Exception as e:
        conn.execute("ROLLBACK")
        raise HTTPException(status_code=500, detail="Eroare la transfer")
    finally:
        conn.close()

@router.get("/history")
def get_history(user_id: str = Depends(get_current_user)):
    conn = get_db()
    try:
        rows = conn.execute("""
            SELECT
                t.id, t.amount, t.description, t.status, t.created_at,
                s.username as sender_username, s.full_name as sender_full_name,
                r.username as receiver_username, r.full_name as receiver_full_name
            FROM transactions t
            JOIN users s ON t.sender_id = s.id
            JOIN users r ON t.receiver_id = r.id
            WHERE t.sender_id=? OR t.receiver_id=?
            ORDER BY t.created_at DESC
            LIMIT 50
        """, (user_id, user_id)).fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()