import XCTest
@testable import WatchCore

/// How to load a set, as the phone sends it by weight (lib/watch-sync.ts loadsOf).
final class LoadLineTests: XCTestCase {
    func testTheLineFollowsTheWeightOnScreen() throws {
        let json = #"{"id":"0025","name":"Bench","mode":"reps","sets":[{"w":155,"r":5,"done":false,"warmup":false}],"loads":[{"w":155,"t":"45 + 10 per side"}]}"#
        let e = try JSONDecoder().decode(Entry.self, from: Data(json.utf8))
        XCTAssertEqual(e.load(for: 155), "45 + 10 per side")
        XCTAssertNil(e.load(for: 160), "a weight changed at the wrist has no line until the phone sends one")
        XCTAssertNil(e.load(for: nil))
        let old = try JSONDecoder().decode(Entry.self, from: Data(#"{"id":"0043","name":"Squat","mode":"reps","sets":[]}"#.utf8))
        XCTAssertNil(old.load(for: 100))
    }
}
