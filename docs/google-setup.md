# Google einrichten (Slides, Docs, Sheets)

Diese Anleitung verbindet Kontor mit einem Google-Konto. Danach kann Kontor Dateien nach Google hochladen
(mit Umwandlung) und Google-Dateien gezielt bearbeiten. Dauer: etwa 15 Minuten.

**Wichtig:** Client-Secret, Service-Account-Schlüssel und die Token-Datei gehören **nie** ins Repo und nie in
einen Chat. Kontor liest sie nur aus Dateien, deren Pfade in `.env` stehen. `.env` selbst ist ebenfalls privat.

## 1. Google-Cloud-Projekt anlegen

1. <https://console.cloud.google.com/> öffnen und mit dem Google-Konto anmelden.
2. Oben auf die Projektauswahl klicken und **Neues Projekt** wählen.
3. Name z. B. `kontor`, **Erstellen**. Danach das neue Projekt oben auswählen.

## 2. APIs aktivieren

Unter **APIs & Dienste → Bibliothek** nacheinander suchen und jeweils **Aktivieren** klicken:

- Google Drive API
- Google Slides API
- Google Docs API
- Google Sheets API

## 3. OAuth-Zustimmungsbildschirm einrichten

1. **APIs & Dienste → OAuth-Zustimmungsbildschirm** (bzw. **Google Auth Platform → Branding**).
2. Nutzertyp **Extern** (privates Konto) oder **Intern** (Workspace-Organisation).
3. App-Name `Kontor`, Support-E-Mail und Kontakt-E-Mail eintragen, speichern.
4. Bei **Extern**: unter **Zielgruppe** bzw. **Testnutzer** das eigene Google-Konto hinzufügen.
   Die App bleibt im Testmodus, das reicht. Hinweis: Im Testmodus laufen Refresh-Tokens nach 7 Tagen ab;
   dann den Schritt 6 wiederholen.
5. Unter **Datenzugriff** bzw. **Bereiche** nur diesen Scope hinzufügen (siehe Schritt 5):
   `https://www.googleapis.com/auth/drive.file`

## 4. OAuth-Client vom Typ „Desktop“ anlegen

1. **APIs & Dienste → Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**.
2. Anwendungstyp **Desktop-App**, Name z. B. `kontor-cli`, **Erstellen**.
3. Client-ID und Client-Secret erscheinen. **JSON herunterladen** und die Datei außerhalb des Repos ablegen,
   z. B. `~/.config/kontor/oauth-client.json`. Die Werte gleich in `.env` übernehmen (Schritt 6).

Kontor nutzt den Loopback-Ablauf: Es startet kurz einen Server auf `127.0.0.1` mit freiem Port, Google leitet
nach der Zustimmung dorthin zurück. Eine Redirect-URI muss man für Desktop-Clients nicht eintragen.

## 5. Scopes so knapp wie möglich

Kontor braucht standardmäßig nur **`drive.file`**:

- Kontor sieht nur Dateien, die es selbst angelegt oder hochgeladen hat (oder die man ihm über die Drive-Auswahl
  gibt). Der Rest von Google Drive bleibt unsichtbar.
- Slides-, Docs- und Sheets-API akzeptieren `drive.file` für genau diese Dateien.
- Folge: Eine **vorhandene** Google-Datei, die nicht über Kontor entstanden ist, liefert `404`. Dann entweder
  die Datei über Kontor neu hochladen oder (nur wenn nötig) einen breiteren Scope setzen, z. B.
  `KONTOR_GOOGLE_SCOPES="https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/presentations"`.
  Breitere Scopes erst nach Rücksprache, sie geben Zugriff auf alle Präsentationen.

## 6. `.env` anlegen und einmal anmelden

Im Repo-Wurzelverzeichnis eine Datei `.env` anlegen (sie ist privat und wird nicht eingecheckt).
Platzhalter durch die eigenen Werte ersetzen:

```
KONTOR_GOOGLE_CLIENT_ID=<Client-ID aus Schritt 4>
KONTOR_GOOGLE_CLIENT_SECRET=<Client-Secret aus Schritt 4>
KONTOR_GOOGLE_TOKEN_FILE=/Users/<name>/.config/kontor/google-token.json
```

Dann einmal die Zustimmung holen:

```
npx tsc -b
node examples/dist/google-auth.js
```

Das Skript gibt eine Google-URL aus. Im Browser öffnen, Konto wählen, zustimmen („Google hat diese App nicht
überprüft“ → **Weiter**, das ist im Testmodus normal). Danach steht der Refresh-Token in der Datei aus
`KONTOR_GOOGLE_TOKEN_FILE` (Rechte `600`). Kontor holt sich damit selbst neue Zugriffstoken.

## 7. Ausprobieren

```
node examples/dist/google-convert.js out/demo-stage.pptx
```

Das Skript prüft zuerst offline, was bei der Umwandlung verloren geht (Lint `google/*`), lädt die Datei dann
hoch, überträgt die `kt:`-IDs und legt ein PDF-Export unter `out/` ab. Den Link zur Google-Datei gibt es aus.

Der echte Integrationstest läuft nur mit gesetzten Variablen, sonst wird er übersprungen:

```
npx vitest run packages/google/test/integration.test.ts
```

Er legt Testdateien an und löscht sie am Ende wieder (`KONTOR_GOOGLE_KEEP_FILES=1` behält sie).

## Alternative: Service-Account (Server, ohne Browser)

Für Automatisierung ohne Nutzer:

1. **IAM & Verwaltung → Dienstkonten → Dienstkonto erstellen**, keine Rollen nötig.
2. Beim Dienstkonto **Schlüssel → Schlüssel hinzufügen → JSON**. Die Datei außerhalb des Repos speichern.
3. In `.env`: `KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE=/pfad/zum/schluessel.json`

Ein Dienstkonto hat ein eigenes, leeres Drive. Dateien, die es anlegt, sieht nur es selbst, bis man sie teilt.
Mit Google Workspace kann der Admin eine domainweite Delegierung einrichten; dann zusätzlich
`KONTOR_GOOGLE_SUBJECT=<nutzer@firma.de>` setzen. Schlüsseldateien sind langlebige Geheimnisse: nur anlegen, wenn
nötig, und bei Verdacht sofort in der Cloud Console löschen.

## Variablen im Überblick

| Variable | Zweck |
|---|---|
| `KONTOR_GOOGLE_CLIENT_ID` | OAuth-Client (Desktop) |
| `KONTOR_GOOGLE_CLIENT_SECRET` | OAuth-Client (Desktop); Google verlangt es auch bei Desktop-Apps |
| `KONTOR_GOOGLE_TOKEN_FILE` | Pfad zur Refresh-Token-Datei, außerhalb des Repos |
| `KONTOR_GOOGLE_SERVICE_ACCOUNT_FILE` | Alternative: Pfad zum Dienstkonto-Schlüssel |
| `KONTOR_GOOGLE_SUBJECT` | Optional: Nutzer für domainweite Delegierung |
| `KONTOR_GOOGLE_SCOPES` | Optional: Scopes, mit Leerzeichen getrennt (Standard: `drive.file`) |
| `KONTOR_GOOGLE_KEEP_FILES` | Optional: Integrationstest löscht seine Dateien nicht |

## Wenn etwas schiefgeht

- `google_http_403` mit „API has not been used“: Schritt 2 für diese API nachholen, ein paar Minuten warten.
- `google_http_404` bei einer vorhandenen Datei: Scope `drive.file` sieht sie nicht (siehe Schritt 5).
- `google_auth_failed: invalid_grant`: Refresh-Token abgelaufen (Testmodus, 7 Tage) oder widerrufen → Schritt 6.
- `google_no_refresh_token`: Zugriff unter <https://myaccount.google.com/permissions> entfernen, Schritt 6 wiederholen.
