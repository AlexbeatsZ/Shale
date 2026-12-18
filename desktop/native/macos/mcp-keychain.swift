import CryptoKit
import Foundation
import Security

// Only the signed Shale host may use this private pipe. Keep the wrapping
// key inside this process, including when migrating from Electron storage.
let flags = SecCSFlags()
func signingIdentity(_ code: SecCode) -> (String, Data)? {
    var ref: SecStaticCode?
    var info: CFDictionary?
    guard SecCodeCheckValidity(code, flags, nil) == errSecSuccess,
          SecCodeCopyStaticCode(code, flags, &ref) == errSecSuccess, let ref,
          SecCodeCopySigningInformation(ref, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
          let fields = info as? [String: Any],
          let id = fields[kSecCodeInfoIdentifier as String] as? String,
          let certs = fields[kSecCodeInfoCertificates as String] as? [SecCertificate],
          let leaf = certs.first else { return nil }
    return (id, SecCertificateCopyData(leaf) as Data)
}

func trustedParent() -> Bool {
    let pid = getppid()
    var host: SecCode?
    var own: SecCode?
    guard pid > 1, SecCodeCopySelf(flags, &own) == errSecSuccess, let own,
          SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributePid: pid] as CFDictionary, flags, &host) == errSecSuccess,
          let host, let caller = signingIdentity(host), let helper = signingIdentity(own) else { return false }
    return caller.0 == "io.github.alexbeatsz.shale" && helper.0 == caller.0 + ".mcp-keychain"
        && caller.1 == helper.1 && getppid() == pid
}

func wrappingKey(create: Bool) -> SymmetricKey? {
    let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "Shale MCP",
        kSecAttrAccount as String: "io.github.alexbeatsz.shale.mcp-keychain"
    ]
    var query = item
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecSuccess, let data = result as? Data, data.count == 32 {
        return SymmetricKey(data: data)
    }
    guard create && status == errSecItemNotFound else { return nil }
    let key = SymmetricKey(size: .bits256)
    var record = item
    record[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
    guard SecItemAdd(record as CFDictionary, nil) == errSecSuccess else { return nil }
    return key
}

guard trustedParent() else { exit(2) }
let action = CommandLine.arguments.dropFirst().first
if action == "background" {
    guard SecKeychainSetUserInteractionAllowed(false) == errSecSuccess else { exit(3) }
}
let input = FileHandle.standardInput.readDataToEndOfFile()
guard !input.isEmpty, input.count <= 32768, let key = wrappingKey(create: action == "seal") else { exit(4) }
do {
    let output: Data
    switch action {
    case "seal":
        guard let box = try AES.GCM.seal(input, using: key).combined else { exit(5) }
        output = box
    case "open", "background":
        output = try AES.GCM.open(AES.GCM.SealedBox(combined: input), using: key)
    default: exit(6)
    }
    FileHandle.standardOutput.write(output)
} catch { exit(7) }
