#!/bin/bash
# Writes docker.dev.env (ENV=dev) or docker.prod.env (ENV=prod). Each value comes from a
# KEY=VALUE argument or, when there's none, from the environment: CD passes its secrets
# that way, so they never appear on a command line.

for ARGUMENT in "$@"
do
    KEY=$(echo $ARGUMENT | cut -f 1 -d '=')
    KEY_LENGTH=${#KEY}

    VALUE=${ARGUMENT:$KEY_LENGTH + 1}

    export "$KEY"="$VALUE"
done

if [ $ENV == 'dev' ]
then
    ENV_FILE='docker.dev.env'
else
    ENV_FILE='docker.prod.env'
fi


if [[ -f "$ENV_FILE" ]]
then
    echo "$ENV_FILE already exists"
    exit 1
fi

# Built aside and moved into place at the end, so a rejected value leaves no partial file.
TMP_FILE=$(mktemp)
trap 'rm -f "$TMP_FILE"' EXIT

# Compose reads single-quoted values literally, so a $ or a # in a secret reaches the app
# unchanged. A single-quoted value can't hold a single quote, a backslash or a line break,
# so those are rejected instead of escaped.
add() {
    case "$2" in
        *"'"* | *\\* | *$'\n'*)
            echo "$1 can't contain a single quote, a backslash or a line break" >&2
            exit 1
            ;;
    esac
    printf "%s='%s'\n" "$1" "$2" >> "$TMP_FILE"
}

FRONTEND_HOST=""
if [ "$ENV" = "dev" ]
then
    FRONTEND_HOST="http://localhost:3000"
    add FRONTEND_HOST "$FRONTEND_HOST"
    # The frontend's dev server proxies the API, so cookies are first-party (see docker.dev.env.example)
    add SAME_SITE_POLICY "lax"
    add SECURE_COOKIE "false"
fi

if [ "$ENV" = "prod" ]
then
    FRONTEND_HOST="https://www.universiteams.com"
    add FRONTEND_HOST "$FRONTEND_HOST"
    add SAME_SITE_POLICY "none"
    add SECURE_COOKIE "true"
fi

add POSTGRES_HOST "postgres"
add POSTGRES_PORT "5432"
add POSTGRES_USER "$POSTGRES_USER"
add POSTGRES_PASSWORD "$POSTGRES_PASSWORD"
add POSTGRES_DB "universiteams"
add REDIS_HOST "redis"
add REDIS_PORT "6379"
add ACCESS_TOKEN_SECRET "$ACCESS_TOKEN_SECRET"
add REFRESH_TOKEN_SECRET "$REFRESH_TOKEN_SECRET"
add EMAIL_VERIFICATION_LINK_SECRET "$EMAIL_VERIFICATION_LINK_SECRET"
add FORGET_PASSWORD_VERIFICATION_LINK_SECRET "$FORGET_PASSWORD_VERIFICATION_LINK_SECRET"
add FORGET_PASSWORD_URL "$FRONTEND_HOST/account/resetPassword"
# The From address of every email. It must be a sender verified in Brevo.
add EMAIL_USER "${EMAIL_USER:-info@universiteams.com}"
add EMAIL_CONFIRMATION_URL "$FRONTEND_HOST/account/verifyEmail"
add SENDGRID_API_KEY "$SENDGRID_API_KEY"
add SENDINBLUE_API_KEY "$SENDINBLUE_API_KEY"
add SUPER_ADMIN_EMAIL "$SUPER_ADMIN_EMAIL"
add SUPER_ADMIN_PASSWORD "$SUPER_ADMIN_PASSWORD"

mv "$TMP_FILE" "$ENV_FILE"
