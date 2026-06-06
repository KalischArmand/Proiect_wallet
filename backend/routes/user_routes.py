from fastapi import APIRouter, Depends
from db.database import get_db
from auth import get_current_user

router = APIRouter(prefix="/api/users", tags=["users"])

@router.get("/me")
def get_me(user_id: str = Depends(get_current_user)):
    conn = get_db()
    try:
        user = conn.execute(
            "SELECT id, email, username, full_name, created_at FROM users WHERE id=?",
            (user_id,)
        ).fetchone()
        return dict(user)
    finally:
        conn.close()

@router.get("/search/{query}")
def search_users(query: str, user_id: str = Depends(get_current_user)):
    conn = get_db()
    try:
        users = conn.execute(
            "SELECT username, full_name FROM users WHERE username LIKE ? AND id != ? LIMIT 5",
            (f"%{query}%", user_id)
        ).fetchall()
        return [dict(u) for u in users]
    finally:
        conn.close()