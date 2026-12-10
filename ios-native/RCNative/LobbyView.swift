import SwiftUI

/// 找团大厅：原生列表，下拉刷新、搜索；宽屏（折叠屏展开、iPad）两列
struct LobbyView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var hSize
    @State private var query = ""
    @State private var onlyOpen = false

    private var shown: [RaidEvent] {
        model.events.filter { e in
            (!onlyOpen || e.isOpen) &&
            (query.isEmpty || e.title.localizedCaseInsensitiveContains(query) ||
             (model.dict?.instance(e.instance_id)?.name.localizedCaseInsensitiveContains(query) ?? false))
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 14), count: hSize == .regular ? 2 : 1), spacing: 14) {
                    ForEach(shown) { e in
                        NavigationLink(value: e) { EventCard(event: e) }
                            .buttonStyle(CardPress())
                            .accessibilityIdentifier("event-card")
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
                if shown.isEmpty && !model.loading {
                    ContentUnavailableView(query.isEmpty ? "暂时没有团" : "没有找到「\(query)」",
                                           systemImage: "magnifyingglass",
                                           description: Text(query.isEmpty ? "下拉刷新看看，或者自己建一个团" : "换个关键词试试"))
                        .padding(.top, 60)
                }
            }
            .background(Color.rcBg)
            .navigationTitle("找团")
            .navigationDestination(for: RaidEvent.self) { EventDetailView(event: $0) }
            .searchable(text: $query, prompt: "副本、团名")
            .refreshable { await model.loadLobby() }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Toggle("只看还能报名的", isOn: $onlyOpen)
                    } label: {
                        Image(systemName: onlyOpen ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
                    }
                }
            }
            .overlay { if model.loading && model.events.isEmpty { ProgressView() } }
            .sensoryFeedback(.selection, trigger: onlyOpen)
        }
    }
}

/// 按下时轻微缩小，像原生 App 的卡片
struct CardPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(duration: 0.25), value: configuration.isPressed)
    }
}

struct EventCard: View {
    @Environment(AppModel.self) private var model
    let event: RaidEvent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                Color.clear
                    .frame(maxWidth: .infinity)
                    .frame(height: 120)
                    .overlay(Art(url: event.artURL))
                    .clipped()
                    .overlay(LinearGradient(colors: [.clear, .black.opacity(0.75)], startPoint: .center, endPoint: .bottom))
                VStack(alignment: .leading, spacing: 2) {
                    Text(model.dict?.instance(event.instance_id)?.name ?? event.instance_id)
                        .font(.caption.weight(.semibold)).foregroundStyle(Color.rcGold)
                    Text(event.title).font(.headline).foregroundStyle(.white).lineLimit(1)
                }
                .padding(12)
                if !event.isOpen {
                    Text("报名已截止").font(.caption2.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 3)
                        .background(.ultraThinMaterial, in: Capsule()).padding(10)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 6) {
                    Image(systemName: "clock").foregroundStyle(.secondary)
                    Text("\(Fmt.day(event.start_at)) \(Fmt.time(event.start_at)) 开打")
                    Text("·").foregroundStyle(.tertiary)
                    Text(Fmt.relative(event.start_at)).foregroundStyle(.secondary)
                    Spacer()
                    Text("\(event.max_size) 人").foregroundStyle(.secondary)
                }
                .font(.subheadline)
                HStack(spacing: 12) {
                    ForEach(Role.allCases, id: \.self) { r in RoleMeter(role: r, have: event.accepted(r), need: event.quota(r)) }
                }
                HStack(spacing: 6) {
                    Image(systemName: "person.crop.circle").foregroundStyle(.secondary)
                    Text(event.commander_name ?? event.leader_name ?? "").lineLimit(1)
                    if let rep = event.leader_rep, let avg = rep.avg, (rep.count ?? 0) > 0 {
                        Image(systemName: "star.fill").font(.caption2).foregroundStyle(Color.rcGold)
                        Text(String(format: "%.1f", avg)).monospacedDigit()
                        Text("(\(rep.count ?? 0))").foregroundStyle(.secondary)
                    } else {
                        Text("新团长").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let s = model.dict?.style(event.style_id)?.name {
                        Text(s).font(.caption).padding(.horizontal, 8).padding(.vertical, 3)
                            .background(Color.white.opacity(0.06), in: Capsule())
                    }
                }
                .font(.subheadline)
            }
            .padding(12)
        }
        .foregroundStyle(.primary)
        .background(Color.rcPanel)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Color.rcLine))
        .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}
