#!/usr/bin/env python3
import subprocess
import logging
import time
import os
import sys

# Configure logging
logging.basicConfig(
    filename='sensor_test.log',
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)

def run_command(command, description):
    """Run a shell command and log the result."""
    try:
        logging.info(f"Attempting: {description}")
        result = subprocess.run(command, shell=True, capture_output=True, text=True, timeout=30)
        if result.returncode == 0:
            logging.info(f"Success: {description}")
            return True, result.stdout
        else:
            logging.error(f"Failed: {description} - Error: {result.stderr}")
            return False, result.stderr
    except subprocess.TimeoutExpired:
        logging.error(f"Timeout: {description}")
        return False, "Command timed out"
    except Exception as e:
        logging.error(f"Exception: {description} - {str(e)}")
        return False, str(e)

def check_rtl_433_installation():
    """Check if rtl_433 is installed."""
    success, output = run_command("which rtl_433", "Check rtl_433 installation")
    return success

def fix_permissions():
    """Run the permissions fix script."""
    script_path = os.path.join(os.getcwd(), "fix_rtl_permissions.sh")
    if os.path.exists(script_path):
        return run_command(f"bash {script_path}", "Run permissions fix script")[0]
    else:
        logging.error("fix_rtl_permissions.sh not found")
        return False

def detect_sensors():
    """Attempt to detect sensors using rtl_433."""
    # Run rtl_433 for a short duration to test detection
    command = "rtl_433 -T 10"  # Test mode for 10 seconds
    success, output = run_command(command, "Detect wireless sensors with rtl_433")
    return success

def main():
    logging.info("Starting sensor detection feedback loop")

    max_retries = 3
    retry_count = 0

    while retry_count < max_retries:
        logging.info(f"Attempt {retry_count + 1} of {max_retries}")

        # Attempt sensor detection
        if detect_sensors():
            logging.info("Sensor detection successful")
            break
        else:
            logging.warning("Sensor detection failed, attempting fixes")

            # Fix permissions
            if not fix_permissions():
                logging.error("Failed to fix permissions")

            # Check installation
            if not check_rtl_433_installation():
                logging.error("rtl_433 not installed or not in PATH")
                # Could attempt installation here, but for now just log
                run_command("sudo apt update && sudo apt install -y rtl-433", "Install rtl_433")

            retry_count += 1
            if retry_count < max_retries:
                logging.info("Retrying in 5 seconds...")
                time.sleep(5)

    if retry_count == max_retries:
        logging.error("All attempts failed")

    logging.info("Sensor detection feedback loop completed")

if __name__ == "__main__":
    main()