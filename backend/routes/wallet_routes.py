from fastapi import APIRouter, Depends
from db.database import get_db
from auth import get_current_user

router = APIRouter(prefix="/api/wallet", tags=["wallet"])

@router.get("/")
def get_wallet(user_id: str = Depends(get_current_user)):
    conn = get_db()
    try:
        wallet = conn.execute(
            "SELECT * FROM wallets WHERE user_id=?", (user_id,)
        ).fetchone()
        return dict(wallet)
    finally:
        conn.close()