# ☁️ CloudVault

A full-stack cloud file storage web application built with Node.js, Express, MongoDB, and AWS S3. Users can register, log in (including via Google OAuth), upload files, organize them in folders, and share files securely.

---

## 🚀 Features

- User authentication (email/password + Google OAuth)
- OTP-based email verification
- File upload, download, and management (powered by AWS S3)
- Folder organization
- File sharing with shareable links
- Rate limiting and security middleware (Helmet, CORS, Mongo Sanitize)
- JWT-based session management

---

## 🛠️ Tech Stack

- **Backend:** Node.js, Express.js
- **Database:** MongoDB (Mongoose)
- **Storage:** AWS S3
- **Auth:** JWT, Google OAuth 2.0, bcryptjs
- **Email:** Nodemailer (SMTP)
- **Frontend:** Vanilla HTML, CSS, JavaScript

---

## 📦 Getting Started

### Prerequisites

- Node.js (v18+)
- MongoDB (local or Atlas)
- AWS account with an S3 bucket
- A Gmail account (or other SMTP provider) for sending OTP emails
- Google OAuth credentials (for Google login)

### Installation

1. **Clone the repository**

   ```bash
   git clone https://github.com/YOUR_USERNAME/cloudvault.git
   cd cloudvault/backend
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Set up environment variables**

   Copy the example env file and fill in your values:

   ```bash
   cp .env.example .env
   ```

   Then edit `.env` with your actual credentials (see the section below).

4. **Start the server**

   ```bash
   npm run dev   # development (nodemon)
   npm start     # production
   ```

   The server will start on `http://localhost:5000` by default.

---

## 🔑 Environment Variables

Create a `.env` file inside the `backend/` folder. **Never commit this file to Git.**

| Variable | Description |
|---|---|
| `PORT` | Port the server runs on (default: `5000`) |
| `NODE_ENV` | Environment (`development` or `production`) |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | Secret key for signing JWT tokens (use a long random string) |
| `AWS_ACCESS_KEY` | AWS IAM access key ID |
| `AWS_SECRET_KEY` | AWS IAM secret access key |
| `AWS_REGION` | AWS region of your S3 bucket (e.g., `ap-south-1`) |
| `AWS_BUCKET_NAME` | Name of your S3 bucket |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 client ID |
| `MAX_FILE_SIZE_MB` | Maximum allowed file upload size in MB |
| `FRONTEND_URL` | URL of the frontend (used for CORS) |
| `SMTP_HOST` | SMTP host (e.g., `smtp.gmail.com`) |
| `SMTP_PORT` | SMTP port (e.g., `587`) |
| `SMTP_SECURE` | Use TLS (`true` for port 465, `false` for 587) |
| `SMTP_USER` | Your email address |
| `SMTP_PASS` | Your email App Password (not your account password) |
| `SMTP_FROM` | Display name and email for sent messages |

See `.env.example` for a template.

---

## 🔐 Setting Up Credentials

### AWS S3
1. Go to [AWS IAM](https://console.aws.amazon.com/iam/) and create a new user with **programmatic access**.
2. Attach the `AmazonS3FullAccess` policy (or a more restricted custom policy for your bucket).
3. Copy the **Access Key ID** and **Secret Access Key** into your `.env`.
4. Create an S3 bucket and set its name in `AWS_BUCKET_NAME`.

### Google OAuth
1. Go to [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project and enable the **Google Identity** API.
3. Under **Credentials**, create an OAuth 2.0 Client ID (Web application).
4. Add your frontend URL as an authorized origin and redirect URI.
5. Copy the **Client ID** into `GOOGLE_CLIENT_ID`.

### Gmail SMTP (App Password)
1. Enable **2-Step Verification** on your Google account.
2. Go to **Google Account → Security → App Passwords**.
3. Generate an App Password for "Mail".
4. Use that 16-character password as `SMTP_PASS` (spaces are fine to include or remove).

---

## 📁 Project Structure

```
cloudvault/
├── backend/
│   ├── config/          # DB and S3 configuration
│   ├── middleware/       # Auth, error handling, upload middleware
│   ├── models/           # Mongoose models (User, File, Folder)
│   ├── routes/           # API route handlers
│   ├── utils/            # Email service and helpers
│   ├── server.js         # App entry point
│   ├── package.json
│   ├── .env.example      # Template for environment variables
│   └── .gitignore
└── frontend/
    ├── css/
    ├── js/
    ├── index.html        # Login/Register page
    ├── dashboard.html    # Main app dashboard
    └── shared.html       # Shared file view
```

---

## ⚠️ Security Notes

- **Never commit your `.env` file.** It is listed in `.gitignore`.
- **Rotate your credentials immediately** if they were ever exposed publicly (e.g., pushed to GitHub accidentally). Go to AWS IAM and deactivate/delete the exposed key pair, then generate new ones.
- Use IAM policies with minimum required permissions for your AWS keys.
- Use a strong, random string for `JWT_SECRET`.

---

## 📄 License

MIT License.
