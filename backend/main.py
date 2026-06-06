from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from db.database import init_db
from routes.auth_routes import router as auth_router
from routes.wallet_routes import router as wallet_router
from routes.transaction_routes import router as transaction_router
from routes.user_routes import router as user_router
from routes.crypto_routes import router as crypto_router

app = FastAPI(title="MetaMax API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(wallet_router)
app.include_router(transaction_router)
app.include_router(user_router)
app.include_router(crypto_router)

@app.get("/api/health")
def health():
    return {"status": "OK", "message": "MetaMax Crypto API running!"}

@app.on_event("startup")
def startup():
    init_db()