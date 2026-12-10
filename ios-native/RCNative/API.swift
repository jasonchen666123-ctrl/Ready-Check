import Foundation
import Observation

/// 直接调用网站现成的接口：后端一行都不用改
enum APIError: LocalizedError {
    case server(String, code: String?)
    var errorDescription: String? { if case let .server(m, _) = self { return m }; return nil }
    var code: String? { if case let .server(_, c) = self { return c }; return nil }
}

struct API {
    static let base = URL(string: "https://web-production-745c5197.up.railway.app")!
    /// 演示/截图用：启动参数带 -sample 时用打包好的示例数据，不连网
    static let sample = ProcessInfo.processInfo.arguments.contains("-sample")

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        let f1 = ISO8601DateFormatter(); f1.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let f2 = ISO8601DateFormatter(); f2.formatOptions = [.withInternetDateTime]
        d.dateDecodingStrategy = .custom { dec in
            let s = try dec.singleValueContainer().decode(String.self)
            if let v = f1.date(from: s) ?? f2.date(from: s) { return v }
            throw DecodingError.dataCorrupted(.init(codingPath: dec.codingPath, debugDescription: "bad date \(s)"))
        }
        return d
    }()

    static func get<T: Decodable>(_ path: String, as _: T.Type = T.self) async throws -> T {
        var req = URLRequest(url: base.appending(path: path))
        req.setValue("zh", forHTTPHeaderField: "Accept-Language")
        return try await send(req)
    }

    static func post<T: Decodable>(_ path: String, body: [String: Any], as _: T.Type = T.self) async throws -> T {
        var req = URLRequest(url: base.appending(path: path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        return try await send(req)
    }

    private static func send<T: Decodable>(_ req: URLRequest) async throws -> T {
        // cookie（大区、登录）由 URLSession 自动保存，跟浏览器一样
        let (data, res) = try await URLSession.shared.data(for: req)
        if let http = res as? HTTPURLResponse, http.statusCode >= 400 {
            let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let msg = (obj?["error"] as? String) ?? ((obj?["error"] as? [String: Any])?["message"] as? String) ?? "服务器错误（\(http.statusCode)）"
            let code = (obj?["code"] as? String) ?? ((obj?["error"] as? [String: Any])?["code"] as? String)
            throw APIError.server(msg, code: code)
        }
        return try decoder.decode(T.self, from: data)
    }

    static func bundled<T: Decodable>(_ name: String) -> T {
        let url = Bundle.main.url(forResource: name, withExtension: "json")!
        return try! decoder.decode(T.self, from: Data(contentsOf: url))
    }
}

@MainActor @Observable
final class AppModel {
    var dict: Catalog?
    var events: [RaidEvent] = []
    var loading = false
    var error: String?
    var needsRegion = false
    var regionId: String? = UserDefaults.standard.string(forKey: "region")

    func loadDictionary() async {
        if API.sample { dict = API.bundled("sample-dict"); return }
        dict = try? await API.get("/api/dictionary")
    }

    func loadLobby() async {
        loading = true; defer { loading = false }
        if API.sample { events = (API.bundled("sample-lobby") as LobbyPage).items; return }
        do {
            events = try await API.get("/api/events", as: LobbyPage.self).items
            error = nil
        } catch let e as APIError where e.code == "REGION_REQUIRED" {
            needsRegion = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    func chooseRegion(_ id: String) async {
        struct R: Decodable { var regionId: String? }
        if !API.sample { _ = try? await API.post("/api/region", body: ["region_id": id], as: R.self) }
        regionId = id
        UserDefaults.standard.set(id, forKey: "region")
        needsRegion = false
        await loadLobby()
    }
}
