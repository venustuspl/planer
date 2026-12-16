import os
import subprocess


class Tools:

    def __init__(self):
        pass

    def upgrade_core(self) -> str:
        """
        Aktualizuje system Ubuntu oraz wszystkie aplikacje (APT, Snap, Flatpak/Flathub, Firmware)
        i czyści cache (APT, PM2, Thumbnails, Journalctl).
        """
        thumb_path = os.path.expanduser("~/.cache/thumbnails/*")

        # (Nazwa kroku, polecenie, timeout_w_sekundach, czy_uzyc_shell)
        commands = [
            ("APT Update", ["sudo", "apt", "update"], 60, False),
            ("APT Full Upgrade (wszystkie pakiety APT)", ["sudo", "apt", "full-upgrade", "-y"], 600, False),
            ("APT Autoremove", ["sudo", "apt", "autoremove", "--purge", "-y"], 120, False),
            ("APT Clean", ["sudo", "apt", "clean"], 60, False),
            ("Snap Refresh (wszystkie aplikacje Snap)", ["sudo", "snap", "refresh"], 300, False),
            ("Flatpak Update (wszystkie aplikacje Flatpak)", ["flatpak", "update", "-y"], 300, False),
            ("Firmware Refresh", ["sudo", "fwupdmgr", "refresh", "--force"], 60, False),
            ("Firmware Update", ["sudo", "fwupdmgr", "update", "-y"], 300, False),
            ("Journalctl Vacuum", ["sudo", "journalctl", "--vacuum-time=14d"], 60, False),
            (
                "Snap Vacuum",
                "sudo snap list --all | awk '/disabled/{print $1, $3}' | while read snapname rev; do sudo snap remove \"$snapname\" --revision=\"$rev\"; done",
                180,
                True,
            ),
            ("PM2 Logs Flush", ["pm2", "flush"], 60, False),
            ("Thumbnail Cache Clean", f"rm -rf {thumb_path}", 60, True),
        ]

        report = "**Pełna aktualizacja systemu i wszystkich aplikacji (APT, Snap, Flatpak, Firmware) zakończona!**\n\n"

        for name, cmd, timeout, use_shell in commands:
            try:
                res = subprocess.run(
                    cmd,
                    capture_output=True,
                    text=True,
                    timeout=timeout,
                    shell=use_shell,
                )
                output = (
                    res.stdout.strip() if res.stdout else "Brak danych wyjściowych."
                )

                if res.returncode == 0:
                    report += f"### ✅ {name}\n```text\n{output[:1000]}\n```\n\n"
                else:
                    report += f"### ⚠️ {name} (Kod: {res.returncode})\n```text\n{res.stderr.strip() or output}\n```\n\n"

            except subprocess.TimeoutExpired:
                report += f"### ⏱️ {name}\n> *Przekroczono limit czasu (timeout).* \n\n"
            except Exception as e:
                report += f"### ❌ {name}\n> *Błąd: {str(e)}*\n\n"

        return report

if __name__ == "__main__":
    tools = Tools()
    print(tools.upgrade_core())