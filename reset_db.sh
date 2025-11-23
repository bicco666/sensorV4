#!/bin/bash

# Script to reset the temperature database by deleting temperature.db
# This clears old data without raw_data, ensuring new measurements include full raw_data when run before start.sh

rm -f temperature.db

echo "Database reset complete. temperature.db has been deleted."