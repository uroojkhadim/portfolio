/**
 * PostgreSQL Schema & Migrations (Neon / Supabase / Vercel Postgres)
 * Idempotent DDL: safe to run on cold starts.
 */

export const POSTGRES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS admin_users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT DEFAULT 'Admin',
    role TEXT DEFAULT 'admin',
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    id SERIAL PRIMARY KEY,
    key TEXT UNIQUE NOT NULL,
    value TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS about_content (
    id SERIAL PRIMARY KEY,
    name TEXT,
    title TEXT,
    role TEXT,
    bio TEXT,
    hero_heading TEXT,
    hero_description TEXT,
    about_heading TEXT,
    about_description TEXT,
    availability_status TEXT DEFAULT 'Available for Remote Roles & Internships',
    availability_active INTEGER DEFAULT 1,
    profile_image TEXT DEFAULT '/profile.png',
    university TEXT,
    degree TEXT,
    location TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS projects (
    id SERIAL PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT DEFAULT 'web',
    image TEXT,
    alt_text TEXT,
    live_url TEXT,
    github_url TEXT,
    technologies TEXT DEFAULT '[]',
    featured INTEGER DEFAULT 0,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1,
    show_in_career INTEGER DEFAULT 1,
    show_in_freelance INTEGER DEFAULT 0,
    freelance_category TEXT,
    freelance_summary TEXT,
    freelance_metrics TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS project_media (
    id SERIAL PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    caption TEXT,
    media_type TEXT DEFAULT 'image',
    storage_provider TEXT DEFAULT 'local',
    storage_key TEXT,
    display_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS skill_categories (
    id SERIAL PRIMARY KEY,
    category_key TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    gradient TEXT,
    icon_name TEXT,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS skills (
    id SERIAL PRIMARY KEY,
    category_id INTEGER REFERENCES skill_categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    tag TEXT,
    highlight INTEGER DEFAULT 0,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS education (
    id SERIAL PRIMARY KEY,
    degree TEXT NOT NULL,
    field TEXT,
    institution TEXT NOT NULL,
    location TEXT,
    period TEXT,
    description TEXT,
    highlights TEXT DEFAULT '[]',
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS experience (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    company TEXT NOT NULL,
    location TEXT,
    period TEXT,
    type TEXT DEFAULT 'work',
    description TEXT,
    highlights TEXT DEFAULT '[]',
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS certificates (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    issuer TEXT,
    issue_date TEXT,
    credential_url TEXT,
    file_url TEXT,
    image TEXT,
    storage_provider TEXT DEFAULT 'local',
    storage_key TEXT,
    description TEXT,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    doc_type TEXT DEFAULT 'cv',
    file_url TEXT NOT NULL,
    file_name TEXT,
    file_size INTEGER,
    mime_type TEXT,
    storage_provider TEXT DEFAULT 'local',
    storage_key TEXT,
    is_active_cv INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1,
    uploaded_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS services (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    icon_name TEXT,
    features TEXT DEFAULT '[]',
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS social_links (
    id SERIAL PRIMARY KEY,
    platform TEXT NOT NULL,
    label TEXT,
    url TEXT NOT NULL,
    icon_name TEXT,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS freelance_categories (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    icon_name TEXT,
    display_order INTEGER DEFAULT 0,
    published INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS chatbot_knowledge (
    id SERIAL PRIMARY KEY,
    topic TEXT NOT NULL,
    keywords TEXT DEFAULT '[]',
    answer TEXT NOT NULL,
    category TEXT DEFAULT 'general',
    published INTEGER DEFAULT 1,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id SERIAL PRIMARY KEY,
    message_uid TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT DEFAULT 'unread',
    archived INTEGER DEFAULT 0,
    client_ip TEXT,
    email_status TEXT DEFAULT 'pending',
    whatsapp_status TEXT DEFAULT 'pending',
    replied_at TIMESTAMPTZ,
    reply_text TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS chat_conversations (
    id SERIAL PRIMARY KEY,
    conversation_uid TEXT UNIQUE NOT NULL,
    visitor_id TEXT NOT NULL,
    visitor_name TEXT,
    visitor_email TEXT,
    status TEXT DEFAULT 'active',
    unread_count INTEGER DEFAULT 0,
    message_count INTEGER DEFAULT 0,
    last_message_preview TEXT,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    last_activity_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id SERIAL PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
    sender_type TEXT NOT NULL,
    content TEXT NOT NULL,
    provider TEXT,
    is_read INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS notification_logs (
    id SERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    recipient TEXT NOT NULL,
    channel TEXT DEFAULT 'email',
    status TEXT NOT NULL,
    attempts INTEGER DEFAULT 1,
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER DEFAULT 1,
    reset_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id SERIAL PRIMARY KEY,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    summary TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE INDEX IF NOT EXISTS idx_projects_published ON projects(published, category, display_order);
  CREATE INDEX IF NOT EXISTS idx_contact_messages_status ON contact_messages(status, archived, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_chat_conversations_status ON chat_conversations(status, last_activity_at DESC);
  CREATE INDEX IF NOT EXISTS idx_chat_conversations_visitor ON chat_conversations(visitor_id);
  CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id, created_at ASC);
  CREATE INDEX IF NOT EXISTS idx_notification_logs_ref ON notification_logs(event_type, reference_id);
  CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC);
`;
