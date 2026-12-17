#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#include <node_api.h>

// Query the main app's notification center. A helper process has its own identity.
static void deliver(napi_env env, napi_value callback, void *context, void *data) {
  if (!env) return;
  napi_value result, receiver;
  napi_get_undefined(env, &receiver);
  napi_create_string_utf8(env, data, NAPI_AUTO_LENGTH, &result);
  napi_call_function(env, receiver, callback, 1, &result, NULL);
}

static napi_value readPermission(napi_env env, napi_callback_info info) {
  napi_value callback, name;
  size_t count = 1;
  napi_get_cb_info(env, info, &count, &callback, NULL, NULL);
  napi_create_string_utf8(env, "notificationPermission", NAPI_AUTO_LENGTH, &name);
  napi_threadsafe_function completion;
  if (!count || napi_create_threadsafe_function(env, callback, NULL, name, 1, 1,
      NULL, NULL, NULL, deliver, &completion) != napi_ok) {
    napi_throw_error(env, NULL, "Notification permission callback unavailable");
    return NULL;
  }
  napi_unref_threadsafe_function(env, completion);
  [[UNUserNotificationCenter currentNotificationCenter]
    getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
      char *state = "unknown";
      if (settings) {
        switch (settings.authorizationStatus) {
          case UNAuthorizationStatusAuthorized:
          case UNAuthorizationStatusProvisional: state = "authorized"; break;
          case UNAuthorizationStatusDenied: state = "denied"; break;
          case UNAuthorizationStatusNotDetermined: state = "undetermined"; break;
          default: break;
        }
      }
      napi_status status = napi_call_threadsafe_function(completion, state, napi_tsfn_nonblocking);
      if (status != napi_closing) napi_release_threadsafe_function(completion, napi_tsfn_release);
    }];
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value read;
  napi_create_function(env, "readPermission", NAPI_AUTO_LENGTH, readPermission, NULL, &read);
  return read;
}
