import Foundation

struct LeaderRep: Codable, Hashable {
    var avg: Double?
    var count: Int?
    var raids: Int?
    var is_new: Bool?
}

struct RaidEvent: Codable, Identifiable, Hashable {
    let id: String
    var leader_name: String?
    var title: String
    var description: String?
    var instance_id: String
    var realm_id: String?
    var faction: String?
    var style_id: String?
    var loot_id: String?
    var loot_note: String?
    var gather_at: Date?
    var start_at: Date
    var signup_deadline: Date?
    var max_size: Int
    var quota_tank: Int
    var quota_healer: Int
    var quota_dps: Int
    var min_level: Int?
    var class_preferences: String?
    var gather_location: String?
    var voice_requirement: String?
    var progress_note: String?
    var gear_requirements: String?
    var rules: String?
    var status: String
    var commander_name: String?
    var accepted_tank: Int?
    var accepted_healer: Int?
    var accepted_dps: Int?
    var candidate_count: Int?
    var my_status: String?
    var leader_rep: LeaderRep?

    var filled: Int { (accepted_tank ?? 0) + (accepted_healer ?? 0) + (accepted_dps ?? 0) }
    var isOpen: Bool { status == "published" && (signup_deadline ?? start_at) > Date() }
}

struct LobbyPage: Codable { var items: [RaidEvent]; var total: Int }
struct EventDetail: Codable { var event: RaidEvent }

struct Named: Codable, Hashable, Identifiable {
    let id: String
    var name_zh: String?
    var name_en: String?
    var short_zh: String?
    var region_id: String?
    var default_size: Int?
    var name: String {
        let zh = Locale.preferredLanguages.first?.hasPrefix("zh") ?? true
        return (zh ? name_zh : name_en) ?? name_zh ?? name_en ?? id
    }
}

struct Catalog: Codable {
    var instances: [Named]
    var regions: [Named]
    var realms: [Named]
    var raidStyles: [Named]
    var lootMethods: [Named]

    func instance(_ id: String) -> Named? { instances.first { $0.id == id } }
    func realm(_ id: String?) -> Named? { realms.first { $0.id == id } }
    func style(_ id: String?) -> Named? { raidStyles.first { $0.id == id } }
    func loot(_ id: String?) -> Named? { lootMethods.first { $0.id == id } }
}

enum Role: String, CaseIterable {
    case tank, healer, dps
    var label: String {
        switch self {
        case .tank: return "坦克"
        case .healer: return "治疗"
        case .dps: return "输出"
        }
    }
    var symbol: String {
        switch self {
        case .tank: return "shield.fill"
        case .healer: return "cross.fill"
        case .dps: return "flame.fill"
        }
    }
}

extension RaidEvent {
    func quota(_ r: Role) -> Int {
        switch r {
        case .tank: return quota_tank
        case .healer: return quota_healer
        case .dps: return quota_dps
        }
    }
    func accepted(_ r: Role) -> Int {
        switch r {
        case .tank: return accepted_tank ?? 0
        case .healer: return accepted_healer ?? 0
        case .dps: return accepted_dps ?? 0
        }
    }
}
