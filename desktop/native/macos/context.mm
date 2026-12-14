#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#include <node_api.h>

// Read the first responder inside Electron's own main process. An external
// helper can see the keyboard layout but cannot see this window's input client.
static napi_value inspect(napi_env env, napi_callback_info) {
    @autoreleasepool {
        NSString *state = @"inactive";
        if ([NSThread isMainThread] && NSApp.active) {
            NSResponder *responder = NSApp.keyWindow.firstResponder;
            if ([responder isKindOfClass:NSView.class] &&
                [responder respondsToSelector:@selector(hasMarkedText)]) {
                id<NSTextInputClient> client = (id<NSTextInputClient>)responder;
                state = client.hasMarkedText ? @"marked" :
                    (((NSView *)responder).inputContext ? @"ready" : @"missing");
            }
        }
        napi_value result;
        napi_create_string_utf8(env, state.UTF8String, NAPI_AUTO_LENGTH, &result);
        return result;
    }
}

// Kept in the main process only. Neither renderer receives the source ID.
static napi_value source(napi_env env, napi_callback_info) {
    @autoreleasepool {
        TISInputSourceRef current = TISCopyCurrentKeyboardInputSource();
        NSString *ident = current ? (__bridge NSString *)TISGetInputSourceProperty(current, kTISPropertyInputSourceID) : nil;
        napi_value result;
        napi_create_string_utf8(env, (ident ?: @"").UTF8String, NAPI_AUTO_LENGTH, &result);
        if (current) CFRelease(current);
        return result;
    }
}

static napi_value kind(napi_env env, napi_callback_info) {
    TISInputSourceRef current = TISCopyCurrentKeyboardInputSource();
    CFTypeRef type = current ? TISGetInputSourceProperty(current, kTISPropertyInputSourceType) : nullptr;
    const char *category = !type ? "unknown" : CFEqual(type, kTISTypeKeyboardLayout) ? "layout" : "input-method";
    if (current) CFRelease(current);
    napi_value result;
    napi_create_string_utf8(env, category, NAPI_AUTO_LENGTH, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_property_descriptor properties[] = {
        {"inspect", nullptr, inspect, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"kind", nullptr, kind, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"source", nullptr, source, nullptr, nullptr, nullptr, napi_default, nullptr}
    };
    napi_define_properties(env, exports, sizeof(properties) / sizeof(*properties), properties);
    napi_value name;
    NSString *notification = (__bridge NSString *)kTISNotifySelectedKeyboardInputSourceChanged;
    napi_create_string_utf8(env, notification.UTF8String, NAPI_AUTO_LENGTH, &name);
    napi_set_named_property(env, exports, "notification", name);
    return exports;
}
