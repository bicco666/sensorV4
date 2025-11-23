#!/bin/bash

# Kill ingest_service.py processes
pkill -f ingest_service.py

# Kill collector.py processes
pkill -f collector.py