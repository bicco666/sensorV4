#!/bin/bash

echo "Starte Temperatur-Sensor Dashboard..."

# Aktiviere venv
source venv/bin/activate

# Erstelle DB-Tabellen
echo "Erstelle DB-Tabellen..."
python models.py  # Führt create_tables aus

# Starte Ingest Service im Hintergrund
echo "Starte Ingest Service auf http://localhost:8000..."
python ingest_service.py &
SERVICE_PID=$!

# Warte kurz
sleep 2

# Starte Collector im Hintergrund
echo "Starte Collector (rtl_433)..."
python collector.py &
COLLECTOR_PID=$!

# Öffne Dashboard im Browser (nur wenn nicht root)
if [ "$EUID" -ne 0 ]; then
    echo "Öffne Dashboard im Browser..."
    xdg-open http://localhost:8000/dashboard.html
fi

echo "System läuft! Drücke Ctrl+C zum Beenden."

# Warte auf Interrupt
trap "echo 'Beende...'; kill $SERVICE_PID $COLLECTOR_PID; exit" INT
wait