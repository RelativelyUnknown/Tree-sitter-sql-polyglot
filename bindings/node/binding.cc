#include <napi.h>
#include <uv.h>
#include <string>

typedef struct TSLanguage TSLanguage;

extern "C" TSLanguage *tree_sitter_sql();

// "tree-sitter", "language" hashed with BLAKE2
const napi_type_tag LANGUAGE_TYPE_TAG = {
    0x8AF2E5212AD58ABF, 0xD5006CAD83ABBA16
};

// loadLibrary(path, symbol): opens a dialect's shared library (docs/dialects.md) and wraps the
// TSLanguage its exported function returns, the same way the base grammar is wrapped. The library
// stays loaded for the life of the process: the language points into it.
Napi::Value LoadLibrary(const Napi::CallbackInfo &info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
        throw Napi::TypeError::New(env, "loadLibrary(path, symbol) takes two strings");
    }
    std::string path = info[0].As<Napi::String>().Utf8Value();
    std::string symbol = info[1].As<Napi::String>().Utf8Value();

    uv_lib_t *lib = new uv_lib_t;
    if (uv_dlopen(path.c_str(), lib) != 0) {
        std::string message = path + " could not be opened as a library: " + uv_dlerror(lib);
        uv_dlclose(lib);
        delete lib;
        throw Napi::Error::New(env, message);
    }
    void *function = nullptr;
    if (uv_dlsym(lib, symbol.c_str(), &function) != 0) {
        uv_dlclose(lib);
        delete lib;
        throw Napi::Error::New(env, path + " has no symbol " + symbol);
    }
    auto language = Napi::External<TSLanguage>::New(env, reinterpret_cast<TSLanguage *(*)()>(function)());
    language.TypeTag(&LANGUAGE_TYPE_TAG);
    return language;
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports["name"] = Napi::String::New(env, "sql");
    auto language = Napi::External<TSLanguage>::New(env, tree_sitter_sql());
    language.TypeTag(&LANGUAGE_TYPE_TAG);
    exports["language"] = language;
    exports["loadLibrary"] = Napi::Function::New(env, LoadLibrary, "loadLibrary");
    return exports;
}

NODE_API_MODULE(tree_sitter_sql_binding, Init)
