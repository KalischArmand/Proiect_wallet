from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr
import uuid
from db.database import get_db
from auth import hash_password, verify_password, create_token

router = APIRouter(prefix="/api/auth", tags=["auth"])

class RegisterData(BaseModel):
    email: str
    username: str
    password: str
    full_name: str

class LoginData(BaseModel):
    email: str
    password: str

@router.post("/register")
def register(data: RegisterData):
    conn = get_db()
    try:
        existing = conn.execute(
            "SELECT id FROM users WHERE email=? OR username=?",
            (data.email, data.username)
        ).fetchone()
        if existing:
            raise HTTPException(status_code=400, detail="Email sau username deja folosit")

        user_id = str(uuid.uuid4())
        wallet_id = str(uuid.uuid4())

        conn.execute(
            "INSERT INTO users (id, email, username, password, full_name) VALUES (?,?,?,?,?)",
            (user_id, data.email, data.username, hash_password(data.password), data.full_name)
        )
        conn.execute(
            "INSERT INTO wallets (id, user_id, balance) VALUES (?,?,?)",
            (wallet_id, user_id, 1000.00)
        )
        conn.commit()

        token = create_token(user_id)
        return {
            "token": token,
            "user": {"id": user_id, "email": data.email, "username": data.username, "full_name": data.full_name}
        }
    finally:
        conn.close()

@router.post("/login")
def login(data: LoginData):
    conn = get_db()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE email=?", (data.email,)
        ).fetchone()
        if not user or not verify_password(data.password, user["password"]):
            raise HTTPException(status_code=400, detail="Email sau parola incorecta")

        token = create_token(user["id"])
        return {
            "token": token,
            "user": {"id": user["id"], "email": user["email"], "username": user["username"], "full_name": user["full_name"]}
        }
    finally:
        conn.close()