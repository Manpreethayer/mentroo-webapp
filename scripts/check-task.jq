# Validate bindings without fetching or printing secret values.
def bound: type == "string" and length > 0;
.containerDefinitions[0] as $container
| ($container.environment | from_entries) as $settings
| ($container.secrets | map({key: .name, value: .valueFrom}) | from_entries) as $refs
| $container.name == $svc
  and $settings.APP_ENV == env.TARGET
  and ($settings.SUPABASE_URL | bound) and $settings.SUPABASE_URL == env.SUPABASE_URL
  and ($settings.NEXT_PUBLIC_MENTROO_FEATURES // "") == ""
  and ($refs.DATABASE_URL | bound) and ($refs.REDIS_URL | bound)
  and (if $svc == "api" then
    ($settings.WEB_URL | bound) and $settings.WEB_URL == env.WEB_URL
    and ($settings.INVITE_FROM | bound) and ($settings.S3_BUCKET_FILES | bound)
    and (env.TARGET != "prod" or
      ($settings.INVITE_FROM == "notifications@mentroo.com" and $settings.INVITE_REPLY_TO == "support@mentroo.com"))
    and ($refs.INVITE_SECRET | bound) and ($refs.INVITE_SMTP_URL | bound)
  else
    $svc == "collab" and $settings.COLLAB_REDIS_SYNC == "true"
  end)
