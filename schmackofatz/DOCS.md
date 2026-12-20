# SCHMACKOFATZ

Rezeptbibliothek des Haushalts. Anmeldung mit dem Home-Assistant-Konto; erreichbar
im Tailnet unter einer eigenen HTTPS-Adresse.

## Einrichtung

1. **Tailscale Service anlegen.** In der Tailscale-Konsole einen Service
   `svc:schmackofatz` mit genau dem Port `tcp:443` anlegen und den HA-Knoten als
   Host genehmigen. In der Policy einen Grant ergänzen:
   `{"src": ["autogroup:member"], "dst": ["svc:schmackofatz"], "ip": ["tcp:443"]}`.
   Im Tailscale-Add-on unter *Service hosts* eintragen:
   Name `svc:schmackofatz`, Ziel `http://127.0.0.1:3000`, Protokoll `https`, Port `443`.

   Danach ist die App unter `https://schmackofatz.<tailnet>.ts.net` erreichbar —
   auf jedem Gerät mit aktivem Tailscale, auch im Heimnetz.
2. **Optionen setzen:**
   - `origin`: genau diese Adresse (ohne Schrägstrich am Ende)
   - `ha_external_url`: die Adresse, unter der der Browser Home Assistant im Tailnet
     erreicht (z. B. `https://homeassistant.<tailnet>.ts.net`)
   - `google_client_id`/`google_client_secret`: OAuth-Client „Web" aus der Google
     Cloud Console, Redirect-URI `<origin>/kalender/callback` (nur für den Kalender)
   - `gemini_api_key`: Rezept-Import und Schritt→Zutat-Zuordnung
   - `cloudflare_account_id`/`cloudflare_api_token`: Aquarell-Bilder (Workers AI)

## Daten und Backup

Datenbank, Bilder und das interne Geheimnis liegen in `/data` und sind damit Teil
jedes Home-Assistant-Backups — das ist die einzige Sicherung, einen eigenen
Drive-Spiegel gibt es seit Version 1.1.0 nicht mehr. Für das Backup wird das
Add-on kurz gestoppt (`cold`), damit die SQLite-Datei konsistent ist. Gelöschte
Rezepte sind sofort weg; zurück kommen sie nur über ein Backup.

**`/data/auth_secret` nie verlieren:** Damit sind Bring-Passwörter und
Google-Tokens verschlüsselt. Ohne ihn muss jede Person Bring und Kalender neu
verbinden.

## Wiederherstellung ohne HA-Backup

Fehlt ein HA-Backup, lässt sich die Bibliothek aus einer Kopie des früheren
Drive-Spiegels aufbauen. Gibt es noch keine Datenbank und liegt ein Ordner
`restore/` im Add-on-Konfigordner, wird beim Start einmalig daraus geseedet:

```
/addon_configs/<repo>_schmackofatz/restore/
  md/<kategorie>/*.md     Rezepte
  assets/*.jpg            Bilder
  md-lsjson.json          optional: rclone lsjson -M -R --files-only drive:Rezepte/md
```

Danach wird der Ordner in `restore.erledigt-<zeitstempel>` umbenannt. Fehlende
Schritt→Zutat-Zuordnungen zieht die App selbst nach (ein Rezept alle 15 Sekunden;
ist das Gemini-Kontingent erschöpft, pausiert sie eine Stunde).
