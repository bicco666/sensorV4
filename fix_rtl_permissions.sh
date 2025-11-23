#!/bin/bash

# Script to fix RTL-SDR USB permissions
# Run with: sudo ./fix_rtl_permissions.sh

echo "Fixing RTL-SDR USB permissions..."

# Add udev rule
echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0bda", ATTRS{idProduct}=="2838", GROUP="plugdev", MODE="0666"' > /etc/udev/rules.d/rtl-sdr.rules

# Reload udev rules
udevadm control --reload-rules
udevadm trigger

# Add current user to plugdev group
usermod -a -G plugdev $(whoami)

echo "Done. Reboot or log out/in for changes to take effect."
echo "Also try switching USB port to USB2."