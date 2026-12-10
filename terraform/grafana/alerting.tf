# Where alerts go: every alert to the Telegram group, critical ones also by email (README,
# step 3). The contact points are read-only in Grafana's UI; change them here.
#
# An integration's uid must be unique across all of the stack's contact points.

resource "grafana_apps_notifications_receiver_v1beta1" "telegram" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram"
  }

  spec {
    title = "Telegram"

    telegram_v1 {
      uid     = "universiteams-telegram"
      token   = var.telegram_bot_token
      chat_id = var.telegram_chat_id
    }
  }
}

resource "grafana_apps_notifications_receiver_v1beta1" "telegram_silent" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram-silent"
  }

  spec {
    title = "Telegram, silent"

    telegram_v1 {
      uid                   = "universiteams-telegram-silent"
      token                 = var.telegram_bot_token
      chat_id               = var.telegram_chat_id
      disable_notifications = true
    }
  }
}

resource "grafana_apps_notifications_receiver_v1beta1" "telegram_and_email" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram-and-email"
  }

  spec {
    title = "Telegram and email"

    telegram_v1 {
      uid     = "universiteams-critical-telegram"
      token   = var.telegram_bot_token
      chat_id = var.telegram_chat_id
    }

    email_v1 {
      uid          = "universiteams-critical-email"
      addresses    = var.alert_emails
      single_email = true
    }
  }
}

# The stack's one routing tree, replaced whole. Alerts are routed by their severity label;
# one without it goes to the root's contact point.
#
# Its replacement, grafana_apps_notifications_routingtree_v1beta1, needs a feature toggle and
# names the tree, which this stack calls "user-defined" and newer Grafana "default". Move to it
# with the provider's state hand-off, never a destroy: destroying this resets the routing.
resource "grafana_notification_policy" "this" {
  provider = grafana.stack

  contact_point = grafana_apps_notifications_receiver_v1beta1.telegram.spec.title
  group_by      = ["alertname"]

  group_wait      = "30s"
  group_interval  = "5m"
  repeat_interval = "4h"

  policy {
    matcher {
      label = "severity"
      match = "="
      value = "critical"
    }
    contact_point = grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.title
  }

  policy {
    matcher {
      label = "severity"
      match = "="
      value = "warning"
    }
    contact_point = grafana_apps_notifications_receiver_v1beta1.telegram_silent.spec.title
  }
}
