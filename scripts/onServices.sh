#!/bin/bash
echo "[*] Przywracanie i uruchamianie usług..."
sudo systemctl enable --now ModemManager.service
sudo systemctl enable --now bluetooth.service
sudo systemctl enable --now avahi-daemon.service
echo "[+] Gotowe! Usługi zostały ponownie włączone."
