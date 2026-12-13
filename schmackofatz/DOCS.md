# SCHMACKOFATZ

Rezeptbibliothek des Haushalts. Anmeldung mit dem Home-Assistant-Konto; erreichbar
im Tailnet unter einer eigenen HTTPS-Adresse.

## Einrichtung

1. **Tailscale Service anlegen.** In der Tailscale-Konsole einen Service
   `svc:schmackofatz` (Port 443, HTTPS) anlegen und dem HA-Knoten erlauben, ihn
   anzubieten. Im Tailscale-Add-on unter *Service hosts* eintragen:
   - Name `svc:schmackofatz`, Ziel `http://127.0.0.1:3000`, Protokoll `https`, Port `443`

   Danach ist die App unter `https://schmackofatz.<tailnet>.ts.net` erreichbar.
2. **Optionen setzen:**
   - `origin`: genau diese Adresse (ohne Schrägstrich am Ende)
   - `ha_external_url`: die Adresse, unter der der Browser Home Assistant im Tailnet
     erreicht (z. B. `https://homeassistant.<tailnet>.ts.net`)
   - `google_client_id`/`google_client_secret`: OAuth-Client „Web" aus der Google
     Cloud Console, Redirect-URI `<origin>/kalender/callback` (nur für den Kalender)
   - `gemini_api_key`: Rezept-Import
   - `cloudflare_account_id`/`cloudflare_api_token`: Aquarell-Bilder (Workers AI)
3. **Drive-Spiegel (optional):** `rclone.conf` mit einem Remote namens `drive` nach
   `/addon_configs/<repo>_schmackofatz/rclone.conf` legen (Samba-Freigabe
   `addon_configs`), dann `drive_sync` einschalten.

## Wiederherstellung aus der Drive-Sicherung

Gibt es noch keine Datenbank und liegt ein Ordner `restore/` im Add-on-Konfigordner,
wird beim Start einmalig daraus geseedet:

```
/addon_configs/<repo>_schmackofatz/restore/
  md/<kategorie>/*.md     Rezepte aus Drive Rezepte/md
  assets/*.jpg            Bilder aus Drive Rezepte/assets
  md-lsjson.json          optional: rclone lsjson -M -R --files-only drive:Rezepte/md
```

Danach wird der Ordner in `restore.erledigt-<zeitstempel>` umbenannt. `drive_sync`
erst einschalten, wenn die Bibliothek vollständig ist — der Spiegel überträgt auch
Löschungen.

## Daten und Backup

Datenbank, Bilder und das interne Geheimnis liegen in `/data` und sind damit Teil
jedes Home-Assistant-Backups. Für das Backup wird das Add-on kurz gestoppt (`cold`),
damit die SQLite-Datei konsistent ist.

**`/data/auth_secret` nie verlieren:** Damit sind Bring-Passwörter und
Google-Tokens verschlüsselt. Ohne ihn muss jede Person Bring und Kalender neu
verbinden.
