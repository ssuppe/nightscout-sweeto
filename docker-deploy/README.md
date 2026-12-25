# Nightscout Sweeto — Standalone Docker Deployment

Run **Nightscout Sweeto** on a Synology NAS, Raspberry Pi, Unraid, Portainer, or VPS without needing Git or Node.js.

## Quick Start

1. Copy the example environment file:
   ```bash
   cp nightscout-sweeto.env.example nightscout-sweeto.env
   ```
2. *(Optional)* Edit `nightscout-sweeto.env` to configure **Nurse Mode** (`NURSE_ACCESS_CODE`, `NURSE_NIGHTSCOUT_URL`, `NURSE_NIGHTSCOUT_TOKEN`).
   - Note: `NURSE_NIGHTSCOUT_URL` must be origin-only (no trailing slash).
3. Start the container:
   ```bash
   ./up.sh
   # or: docker compose up -d
   ```
4. Open **`http://<your-server>:8121/`** in your browser.

To stop the container:
```bash
./down.sh
# or: docker compose down
```
