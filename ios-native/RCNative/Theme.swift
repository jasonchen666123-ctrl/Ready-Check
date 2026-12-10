import SwiftUI

extension Color {
    static let rcBg = Color(red: 0.055, green: 0.078, blue: 0.125)      // #0e1420
    static let rcPanel = Color(red: 0.086, green: 0.114, blue: 0.169)
    static let rcGold = Color(red: 0.95, green: 0.76, blue: 0.40)
    static let rcLava = Color(red: 1.0, green: 0.48, blue: 0.30)
    static let rcLine = Color.white.opacity(0.08)
}

extension RaidEvent {
    var artURL: URL { API.base.appending(path: "/art/\(instance_id)-list.webp") }
    var detailArtURL: URL { API.base.appending(path: "/art/\(instance_id)-detail.webp") }
    var webURL: URL { API.base.appending(path: "/raids/\(id)") }
}

/// 活动封面图：没有图的副本用渐变代替
struct Art: View {
    let url: URL
    var body: some View {
        AsyncImage(url: url, transaction: .init(animation: .easeOut(duration: 0.25))) { phase in
            if let img = phase.image {
                img.resizable().scaledToFill()
            } else {
                LinearGradient(colors: [Color(red: 0.2, green: 0.12, blue: 0.3), .rcBg], startPoint: .topTrailing, endPoint: .bottomLeading)
            }
        }
    }
}

enum Fmt {
    static func day(_ d: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "zh_CN"); f.setLocalizedDateFormatFromTemplate("MMMdEEE")
        return f.string(from: d)
    }
    static func time(_ d: Date) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "zh_CN"); f.dateFormat = "HH:mm"
        return f.string(from: d)
    }
    static func relative(_ d: Date) -> String {
        let f = RelativeDateTimeFormatter(); f.locale = Locale(identifier: "zh_CN"); f.unitsStyle = .short
        return f.localizedString(for: d, relativeTo: Date())
    }
}

/// 一个职责的名额：图标 + 已录取/名额 + 细进度条
struct RoleMeter: View {
    let role: Role
    let have: Int
    let need: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                Image(systemName: role.symbol).font(.caption2)
                Text(role.label).font(.caption)
                Spacer(minLength: 2)
                Text("\(have)/\(need)").font(.caption.monospacedDigit()).foregroundStyle(have >= need ? Color.green : Color.primary)
            }
            .foregroundStyle(.secondary)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.white.opacity(0.08))
                    Capsule().fill(have >= need ? Color.green : Color.rcGold)
                        .frame(width: need > 0 ? g.size.width * min(1, CGFloat(have) / CGFloat(need)) : 0)
                }
            }
            .frame(height: 4)
        }
    }
}
