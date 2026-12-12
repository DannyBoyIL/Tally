# Deploying the demo

The public demo runs on one small AWS EC2 instance with Docker Compose: the app image, Postgres and
Caddy (HTTPS). Why one instance and not managed services: [DECISIONS.md](DECISIONS.md).

```
visitor ──HTTPS──▶ Caddy :443 ──▶ app :3000 (API + web app, demo mode) ──▶ Postgres
                   (~/edge)        image: ghcr.io/dannyboyil/tally, built by CI
```

HTTPS is the server's front door, a separate project:
[server-edge](https://github.com/DannyBoyIL/server-edge) in `~/edge`. Its Caddy serves every app on
the server (Tally and [Crosscheck](https://github.com/DannyBoyIL/Crosscheck)) and reaches this one as
`tally` on a Docker network named `edge`. Tally knows nothing about the other apps.

**Cost:** about $12–13/month in eu-north-1 (Stockholm): t4g.micro ~$8, public IPv4 ~$3.65, 10 GB
disk ~$0.85. Stopping the instance stops the compute charge (the IP and disk still cost ~$4.50).

## Demo behaviour

- Starts with a clean database and four sample documents, and again every day at 04:00 UTC
  (a cron job recreates the app container).
- Golden-set images, including the "Try a sample" buttons, replay recorded Claude answers: free.
- Any other image is read live by Claude only with a personal access code from
  `DEMO_ACCESS_CODES` (`name:code` pairs), at most `DEMO_LIVE_PER_CODE_DAILY_CAP` times a day per
  code and `DEMO_LIVE_DAILY_CAP` in total. Without the key the demo is replay-only; with
  the key and no codes yet, visitors can only request one.
- Visitors ask for a code through `DEMO_REQUEST_ACCESS_URL` (a mailto: link or a form). To grant
  one: add `name:code` to `~/tally/.env`, run `docker compose up -d app`, send the code. To
  revoke: remove it and restart the same way. Who used live Claude, and when:
  `docker compose logs app | grep live-extraction`.
- The hard ceiling is a monthly spend limit on the API key's workspace in the Anthropic Console,
  whatever the caps here say.
- Writes are rate-limited per visitor (20 a minute).

## One-time setup

### 1. AWS

The demo runs on a **Free plan** account: credits pay the bill, and the plan has an end date.
**Upgrade to the Paid plan before it ends, or AWS closes the account and the demo with it.** Until
the upgrade, such an account works within one project:
- One region, chosen at sign-up (here eu-north-1, Stockholm); the console has no region menu.
- Classic IAM pages (Security credentials, root MFA) need "advanced features"; EC2, Elastic IPs and
  Budgets work without them.
- You sign in through AWS Settings; "Manage profile" leads to AWS Builder ID, a separate login for
  developer tools that the account does not need.

1. **Billing alarm first:** Billing → Budgets → create a monthly cost budget of $15 with an email
   alert.
2. **EC2 → Launch instance:**
   - Name `tally-demo`; image **Ubuntu Server 24.04 LTS, 64-bit (Arm)**; type **t4g.micro**.
   - Key pair: create one (`tally-demo`, ED25519) and keep the downloaded `.pem` file safe.
   - Network: allow **SSH**, **HTTP** and **HTTPS** from anywhere (SSH is key-only, and CI needs it).
   - Storage: 10 GB gp3.
   - Advanced details → Credit specification: **Standard** (no surprise charges for CPU bursts).
3. **Elastic IP:** EC2 → Elastic IPs → Allocate → Associate with `tally-demo`. The address stays
   the same across stops, so the hostname and certificate keep working.

### 2. The server

```bash
chmod 600 ~/Downloads/tally-demo.pem
scp -i ~/Downloads/tally-demo.pem deploy/setup.sh ubuntu@<elastic-ip>:
ssh -i ~/Downloads/tally-demo.pem ubuntu@<elastic-ip> 'sh setup.sh'
```

Then set up the front door first, by its README: the `edge` network and Caddy, with
`TALLY_DOMAIN` (without a domain of your own, `<ip-with-dashes>.sslip.io`, for 3.120.45.67
`3-120-45-67.sslip.io`, resolves to the server). Then copy the compose file and create the server's
`.env` from [deploy/.env.example](../deploy/.env.example):

```bash
scp -i ~/Downloads/tally-demo.pem deploy/compose.yml ubuntu@<elastic-ip>:tally/
ssh -i ~/Downloads/tally-demo.pem ubuntu@<elastic-ip>
nano tally/.env && chmod 600 tally/.env     # POSTGRES_PASSWORD, optionally the access code and key
```

Start it (from a new SSH session, so the docker group applies):

```bash
ssh -i ~/Downloads/tally-demo.pem ubuntu@<elastic-ip> 'cd tally && docker compose up -d'
```

### 3. The image

Every push to `main` publishes `ghcr.io/dannyboyil/tally` (tags `latest` and the commit SHA). The
package takes the repository's visibility, so it is public and the server pulls it without
credentials; nothing to set. To check: `docker pull ghcr.io/dannyboyil/tally:latest` works without
`docker login`.

### 4. Automatic deploys

So that every merge to `main` deploys by itself, in the repository's Settings → Secrets and
variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `DEPLOY_HOST` | the Elastic IP |
| Secret | `DEPLOY_SSH_KEY` | a deploy-only private key (below) |
| Secret | `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <elastic-ip>` |

A separate key for CI, so the `.pem` never leaves your machine:

```bash
ssh-keygen -t ed25519 -N '' -C tally-deploy -f ~/.ssh/tally-deploy
ssh-copy-id -i ~/.ssh/tally-deploy.pub -o IdentityFile=~/Downloads/tally-demo.pem ubuntu@<elastic-ip>
cat ~/.ssh/tally-deploy        # paste as DEPLOY_SSH_KEY
```

Until `DEPLOY_HOST` is set, the deploy job is skipped. Deploy by hand any time:

```bash
ssh -i ~/Downloads/tally-demo.pem ubuntu@<elastic-ip> 'cd tally && docker compose pull app && docker compose up -d'
```

## Operating it

```bash
docker compose ps                              # on the server, in ~/tally
docker compose logs -f app
docker compose up -d --force-recreate app      # reset the demo now
TAG=<commit sha> docker compose up -d app      # roll back to an earlier release
```
