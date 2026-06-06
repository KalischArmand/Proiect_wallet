from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional
import uuid
import httpx
from db.database import get_db
from auth import get_current_user

router = APIRouter(prefix="/api/crypto", tags=["crypto"])

COINGECKO_URL = "https://api.coingecko.com/api/v3"

SUPPORTED_COINS = [
    "bitcoin", "ethereum", "binancecoin", "solana",
    "dogecoin", "cardano", "ripple", "polkadot"
]

# ── Prețuri live ──────────────────────────────────────────
@router.get("/prices")
async def get_prices():
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                f"{COINGECKO_URL}/coins/markets",
                params={
                    "vs_currency": "usd",
                    "ids": ",".join(SUPPORTED_COINS),
                    "order": "market_cap_desc",
                    "sparkline": False,
                    "price_change_percentage": "24h"
                }
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail="Eroare CoinGecko")
            return resp.json()
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Timeout la CoinGecko")

# ── Grafic 7 zile ─────────────────────────────────────────
@router.get("/chart/{coin_id}")
async def get_chart(coin_id: str):
    if coin_id not in SUPPORTED_COINS:
        raise HTTPException(status_code=400, detail="Coin nesupорtat")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                f"{COINGECKO_URL}/coins/{coin_id}/market_chart",
                params={"vs_currency": "usd", "days": "7", "interval": "daily"}
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail="Eroare grafic")
            data = resp.json()
            return [{"date": p[0], "price": p[1]} for p in data["prices"]]
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="Timeout")

# ── Portofoliu crypto al userului ─────────────────────────
@router.get("/holdings")
def get_holdings(user_id: str = Depends(get_current_user)):
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT * FROM crypto_holdings WHERE user_id=? AND amount > 0",
            (user_id,)
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()

# ── Cumpără crypto ────────────────────────────────────────
class BuyData(BaseModel):
    coin_id: str
    coin_symbol: str
    coin_name: str
    amount_ron: float
    price_usd: float
    usd_to_ron: float

@router.post("/buy")
def buy_crypto(data: BuyData, user_id: str = Depends(get_current_user)):
    if data.amount_ron <= 0:
        raise HTTPException(status_code=400, detail="Suma invalida")
    if data.coin_id not in SUPPORTED_COINS:
        raise HTTPException(status_code=400, detail="Coin nesupорtat")

    conn = get_db()
    try:
        wallet = conn.execute(
            "SELECT balance FROM wallets WHERE user_id=?", (user_id,)
        ).fetchone()
        if not wallet or wallet["balance"] < data.amount_ron:
            raise HTTPException(status_code=400, detail="Fonduri RON insuficiente")

        price_ron = data.price_usd * data.usd_to_ron
        coin_amount = data.amount_ron / price_ron

        conn.execute("BEGIN")
        conn.execute(
            "UPDATE wallets SET balance = balance - ?, updated_at = CURRENT_TIMESTAMP WHERE user_id=?",
            (data.amount_ron, user_id)
        )
        existing = conn.execute(
            "SELECT id, amount FROM crypto_holdings WHERE user_id=? AND coin_id=?",
            (user_id, data.coin_id)
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE crypto_holdings SET amount = amount + ?, updated_at = CURRENT_TIMESTAMP WHERE id=?",
                (coin_amount, existing["id"])
            )
        else:
            conn.execute(
                "INSERT INTO crypto_holdings (id, user_id, coin_id, symbol, amount) VALUES (?,?,?,?,?)",
                (str(uuid.uuid4()), user_id, data.coin_id, data.coin_symbol.upper(), coin_amount)
            )
        conn.execute(
            """INSERT INTO transactions
               (id, sender_id, receiver_id, amount, description, tx_type, coin_id, coin_symbol, coin_amount, coin_price_at_tx)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (str(uuid.uuid4()), user_id, user_id, data.amount_ron,
             f"Cumpărare {data.coin_symbol.upper()}", "buy",
             data.coin_id, data.coin_symbol.upper(), coin_amount, data.price_usd)
        )
        conn.execute("COMMIT")
        new_wallet = conn.execute("SELECT balance FROM wallets WHERE user_id=?", (user_id,)).fetchone()
        return {"success": True, "coin_amount": coin_amount, "new_balance": new_wallet["balance"]}
    except HTTPException:
        conn.execute("ROLLBACK")
        raise
    except Exception as e:
        conn.execute("ROLLBACK")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()

# ── Vinde crypto ──────────────────────────────────────────
class SellData(BaseModel):
    coin_id: str
    coin_symbol: str
    coin_amount: float
    price_usd: float
    usd_to_ron: float

@router.post("/sell")
def sell_crypto(data: SellData, user_id: str = Depends(get_current_user)):
    if data.coin_amount <= 0:
        raise HTTPException(status_code=400, detail="Cantitate invalida")

    conn = get_db()
    try:
        holding = conn.execute(
            "SELECT * FROM crypto_holdings WHERE user_id=? AND coin_id=?",
            (user_id, data.coin_id)
        ).fetchone()
        if not holding or holding["amount"] < data.coin_amount:
            raise HTTPException(status_code=400, detail="Crypto insuficient")

        price_ron = data.price_usd * data.usd_to_ron
        ron_received = data.coin_amount * price_ron

        conn.execute("BEGIN")
        conn.execute(
            "UPDATE wallets SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE user_id=?",
            (ron_received, user_id)
        )
        conn.execute(
            "UPDATE crypto_holdings SET amount = amount - ?, updated_at = CURRENT_TIMESTAMP WHERE user_id=? AND coin_id=?",
            (data.coin_amount, user_id, data.coin_id)
        )
        conn.execute(
            """INSERT INTO transactions
               (id, sender_id, receiver_id, amount, description, tx_type, coin_id, coin_symbol, coin_amount, coin_price_at_tx)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (str(uuid.uuid4()), user_id, user_id, ron_received,
             f"Vânzare {data.coin_symbol.upper()}", "sell",
             data.coin_id, data.coin_symbol.upper(), data.coin_amount, data.price_usd)
        )
        conn.execute("COMMIT")
        new_wallet = conn.execute("SELECT balance FROM wallets WHERE user_id=?", (user_id,)).fetchone()
        return {"success": True, "ron_received": ron_received, "new_balance": new_wallet["balance"]}
    except HTTPException:
        conn.execute("ROLLBACK")
        raise
    except Exception as e:
        conn.execute("ROLLBACK")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()

# ── Transfer P2P crypto ───────────────────────────────────
class CryptoSendData(BaseModel):
    receiver_username: str
    coin_id: str
    coin_symbol: str
    coin_amount: float
    price_usd: float
    usd_to_ron: float
    description: Optional[str] = ""

@router.post("/send")
def send_crypto(data: CryptoSendData, user_id: str = Depends(get_current_user)):
    if data.coin_amount <= 0:
        raise HTTPException(status_code=400, detail="Cantitate invalida")

    conn = get_db()
    try:
        receiver = conn.execute(
            "SELECT id FROM users WHERE username=?", (data.receiver_username,)
        ).fetchone()
        if not receiver:
            raise HTTPException(status_code=404, detail="Utilizatorul nu exista")
        if receiver["id"] == user_id:
            raise HTTPException(status_code=400, detail="Nu poti trimite tie insuti")

        holding = conn.execute(
            "SELECT * FROM crypto_holdings WHERE user_id=? AND coin_id=?",
            (user_id, data.coin_id)
        ).fetchone()
        if not holding or holding["amount"] < data.coin_amount:
            raise HTTPException(status_code=400, detail="Crypto insuficient")

        ron_value = data.coin_amount * data.price_usd * data.usd_to_ron

        conn.execute("BEGIN")
        conn.execute(
            "UPDATE crypto_holdings SET amount = amount - ? WHERE user_id=? AND coin_id=?",
            (data.coin_amount, user_id, data.coin_id)
        )
        existing = conn.execute(
            "SELECT id FROM crypto_holdings WHERE user_id=? AND coin_id=?",
            (receiver["id"], data.coin_id)
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE crypto_holdings SET amount = amount + ? WHERE id=?",
                (data.coin_amount, existing["id"])
            )
        else:
            conn.execute(
                "INSERT INTO crypto_holdings (id, user_id, coin_id, symbol, amount) VALUES (?,?,?,?,?)",
                (str(uuid.uuid4()), receiver["id"], data.coin_id, data.coin_symbol.upper(), data.coin_amount)
            )
        conn.execute(
            """INSERT INTO transactions
               (id, sender_id, receiver_id, amount, description, tx_type, coin_id, coin_symbol, coin_amount, coin_price_at_tx)
               VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (str(uuid.uuid4()), user_id, receiver["id"], ron_value,
             data.description or f"Transfer {data.coin_symbol.upper()}", "crypto_send",
             data.coin_id, data.coin_symbol.upper(), data.coin_amount, data.price_usd)
        )
        conn.execute("COMMIT")
        return {"success": True}
    except HTTPException:
        conn.execute("ROLLBACK")
        raise
    except Exception as e:
        conn.execute("ROLLBACK")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        conn.close()