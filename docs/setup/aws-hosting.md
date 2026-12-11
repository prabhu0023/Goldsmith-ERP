# AWS hosting plan

Status: proposal. Prices are estimates for `ap-south-1` (Mumbai), taken from memory and not checked against current AWS pricing. Confirm them in the AWS Pricing Calculator before committing.

## What the app needs

| Part | Today (local) | On AWS |
| --- | --- | --- |
| Web (React 19 + Vite, static build) | `npm run dev` | S3 + CloudFront |
| API (Express, Node 22) | `npm run dev -w @goldsmith/api` | EC2 `t4g.micro` with Docker and Caddy |
| Database | `postgres:17` in Docker | RDS for PostgreSQL 17 |
| File storage | SeaweedFS (S3-compatible) | S3 |
| Email | Gmail SMTP (`ACCOUNT_EMAIL_MODE=gmail`) | SES |
| Secrets (`.env` values) | `.env` file | SSM Parameter Store |
| DNS and TLS | none | Route 53 + ACM (CloudFront), Caddy (API) |
| Logs and alarms | `ops:watch`, `ALERT_EMAIL` | CloudWatch + existing `ALERT_EMAIL` path |

## Chosen plan: RDS, lowest sensible cost

- RDS PostgreSQL 17, `db.t4g.micro`, single-AZ, 20 GB gp3, private (no public IP).
- One EC2 `t4g.micro` with an Elastic IP, running Caddy and the API in Docker, in the same VPC as RDS.
- S3 buckets for the web build, uploaded files and backups.
- SES for email, SSM Parameter Store for secrets.

### Monthly cost

| Item | Per month (USD) |
| --- | --- |
| RDS `db.t4g.micro`, single-AZ | 13–14 |
| RDS storage, 20 GB gp3 (backups free up to storage size) | 2.50–3 |
| EC2 `t4g.micro` | 7 |
| Public IPv4 address + 8–10 GB disk | 4.50 |
| S3 + CloudFront | 1–2 |
| Route 53, SES, SSM, ACM, CloudWatch | 1–3 |
| **Total** | **about 28–35** (roughly ₹2,400–3,000) |

Ways to lower it:

- RDS Reserved Instance (1 year, no upfront): about 30% off RDS, about $4/month saved.
- EC2 Savings Plan or reserved instance: about $2/month saved.
- Free tier: an older account may get 12 months of `db.t4g.micro` and 20 GB. A new account gets free-plan credits instead. Check Billing.

Avoid these, which add cost without need at this scale:

- Multi-AZ RDS: doubles the RDS cost.
- NAT gateway: about $35/month.
- ALB: about $18/month.
- Public RDS access: adds an IPv4 charge and is a security risk.

### Cheaper alternative (no RDS): about $14–18/month

One Lightsail 2 GB instance, or EC2 `t4g.small`, runs the API, Postgres 17 and Caddy in Docker Compose. Nightly `pg_dump` goes to S3 and instance snapshots are on. The web build, files, SES and DNS are the same as above. The trade-off is that the database shares memory with the API, and you run backups and restores yourself.

### Move-up option: about $50–65/month

ECS Fargate (0.25 vCPU, 0.5 GB) behind an ALB, RDS `db.t4g.micro`, same S3, CloudFront and SES. This adds automated deploys, no server patching and an easy path to more than one task. The ALB and RDS are most of the cost.

## Architecture

```
                         Users (browser / phone)
                                  │
                         Route 53 (DNS, your domain)
                       ┌──────────┴───────────┐
                       │                      │
              app.example.com          api.example.com
                       │                      │
                  CloudFront                  │ HTTPS (443)
                  (ACM cert)                  │
                       │                      │
                 S3 bucket: web      ┌────────▼───────────────────────────┐
                 (React build,       │ VPC 10.0.0.0/16                    │
                  private, OAC)      │                                    │
                                     │  Public subnet (AZ-a)              │
                                     │  ┌──────────────────────────────┐  │
                                     │  │ EC2 t4g.micro + Elastic IP   │  │
                                     │  │  Caddy (TLS, reverse proxy)  │  │
                                     │  │   └─► Express API (Docker)   │  │
                                     │  │  IAM instance role           │  │
                                     │  └───────┬──────────┬───────────┘  │
                                     │          │ 5432     │              │
                                     │  Private subnets (AZ-a, AZ-b)      │
                                     │  ┌───────▼──────────┐             │
                                     │  │ RDS PostgreSQL 17│             │
                                     │  │ db.t4g.micro,    │             │
                                     │  │ single-AZ, gp3   │             │
                                     │  └──────────────────┘             │
                                     └──────────┬─────────────────────────┘
                                                │ S3 gateway endpoint (free)
                  ┌─────────────────────────────┼───────────────────┐
                  │                             │                   │
          S3: files bucket             S3: backups bucket     SES (email)
          (uploads, private)           (pg_dump, versioned,   SSM Parameter Store
                                        lifecycle rules)      CloudWatch (logs, alarms)
                                                              └─► SNS/email → ALERT_EMAIL
```

### Request flow

1. The browser loads the React build from CloudFront, which reads a private S3 bucket.
2. The browser calls `api.example.com`. Route 53 points it at the EC2 Elastic IP. Caddy terminates TLS and proxies to Express.
3. Express reaches RDS over the private network on port 5432. The RDS security group accepts connections only from the EC2 security group.
4. The API reads and writes S3 with the instance role. There are no access keys.
5. The API sends account and notice emails through SES instead of Gmail SMTP.
6. Config values such as `SESSION_SECRET` and the database URL live in SSM Parameter Store. The instance reads them at start-up.

## Backups and operations

- Database: RDS automated backups with 7-day point-in-time restore, plus the nightly `backup:db` dump to the S3 backups bucket.
- Files: S3 versioning plus the `backup:files` job.
- Server: nightly EBS snapshot. The instance can be rebuilt from Docker Compose.
- Alerts: CloudWatch alarms (CPU, disk, RDS storage, uptime check) plus the existing `ALERT_EMAIL` path.
- Deploys: GitHub Actions builds the image, then SSM Run Command pulls and restarts it. Web deploys sync to S3 and invalidate CloudFront.
- Restore: rehearse with the existing `restore:db` scripts (see `restore-drill.md`) before go-live.

## Security

- RDS is private with no public IP. EC2 allows only ports 80 and 443 from the internet. SSH is closed in favour of SSM Session Manager.
- All S3 buckets block public access.
- The instance role is least-privilege: specific buckets, SES sending and SSM parameters only.
- RDS, EBS and S3 are encrypted.
- Web and API use different origins. Use `app.example.com` and `api.example.com` under one parent domain, and check cookie and CORS settings.

## Constraints and open items

- Run exactly one API instance. Rate limits and sessions are held in memory.
- RDS single-AZ can have a few minutes of downtime during maintenance. The second private subnet exists only because an RDS subnet group needs two AZs, and it allows Multi-AZ later.
- `t4g.micro` has 1 GB RAM. Move to `t4g.small` if memory runs short.
- Not yet checked: whether the code uses Postgres extensions that RDS does not support.
- Code changes needed before deploying: point the file store at S3, send email through SES, and read config from SSM. None of these is done yet.
- Growth path: add an ALB and Fargate in front of the same RDS, S3 and SES setup.
