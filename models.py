from sqlalchemy import create_engine, Column, Integer, String, Float, DateTime, Boolean, Text, inspect, text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
import datetime

Base = declarative_base()

class Measurement(Base):
    __tablename__ = 'measurements'

    id = Column(Integer, primary_key=True, autoincrement=True)
    device_id = Column(String, nullable=False, index=True)
    protocol = Column(String, nullable=False)
    timestamp_utc = Column(DateTime, nullable=False, index=True)
    temperature_c = Column(Float, nullable=True)
    battery_ok = Column(Boolean, nullable=True)
    rssi_dbm = Column(Float, nullable=True)
    humidity = Column(Float, nullable=True)
    channel = Column(String, nullable=True)
    raw = Column(Text, nullable=True)

    def __repr__(self):
        return f"<Measurement(device_id={self.device_id}, temp={self.temperature_c})>"
class RememberedDevice(Base):
    __tablename__ = 'remembered_devices'

    id = Column(Integer, primary_key=True, autoincrement=True)
    device_id = Column(String, nullable=False)
    added_at = Column(DateTime, nullable=False)
    notes = Column(Text, nullable=True)

    def __repr__(self):
        return f"<RememberedDevice(device_id={self.device_id}, added_at={self.added_at})>"

# Database setup
DATABASE_URL = "sqlite:///./temperature.db"  # Use SQLite for MVP, change to PostgreSQL later

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def create_tables():
    Base.metadata.create_all(bind=engine)
    # Ensure new columns exist when upgrading existing SQLite DB
    inspector = inspect(engine)
    columns = {col["name"] for col in inspector.get_columns("measurements")}
    with engine.connect() as connection:
        if "humidity" not in columns:
            connection.execute(text("ALTER TABLE measurements ADD COLUMN humidity FLOAT"))
        if "channel" not in columns:
            connection.execute(text("ALTER TABLE measurements ADD COLUMN channel VARCHAR"))

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

if __name__ == "__main__":
    create_tables()
    print("DB-Tabellen erstellt.")
