import json
import os
import glob


class DataManager:
    def __init__(self, data_dir):
        self.data_dir = data_dir
        self.config_file = os.path.join(data_dir, "config.json")
        self.teams_file = os.path.join(data_dir, "teams.json")
        self.tournament_file = os.path.join(data_dir, "tournament.json")
        self.rankings_file = os.path.join(data_dir, "rankings.json")
        self.records_dir = os.path.join(data_dir, "records")

        self.default_config = {"totalLaps": 3, "wpPerLap": 8, "numTrials": 2, "penaltySeconds": 2}
        self.default_teams = [{"id": 1, "name": "default_dummy"}]

        self.default_tournament = {
            "matches": {
                "p1": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "q1": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "q2": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "q3": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "q4": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "s1": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "s2": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
                "f1": {"t1": None, "t2": None, "r1": None, "r2": None, "r3": None, "winner": None},
            },
            "rankings": {},
        }

        os.makedirs(self.records_dir, exist_ok=True)

    def _load_json(self, filepath, default=None):
        if not os.path.exists(filepath):
            return default
        try:
            with open(filepath, "r", encoding="utf-8") as f:
                return json.load(f)
        except:
            return default

    def _save_json(self, filepath, data):
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=4)

    def load_data(self):
        config = self._load_json(self.config_file, self.default_config)
        teams_list = self._load_json(self.teams_file, self.default_teams)
        teams_map = {t["id"]: t.copy() for t in teams_list}
        name_to_id = {t["name"]: t["id"] for t in teams_list}
        record_files = glob.glob(os.path.join(self.records_dir, "*.json"))

        for r_file in record_files:
            data = self._load_json(r_file)
            if not data:
                continue
            tname = data.get("team_name")
            tid = name_to_id.get(tname)
            trial = data.get("trial")
            if tid and trial and tid in teams_map:
                teams_map[tid][f"t{trial}_wp"] = data.get("wp", 0)
                teams_map[tid][f"t{trial}_time"] = data.get("time", 0)
                teams_map[tid][f"t{trial}_penalty"] = data.get("penalty", 0)

        return {"config": config, "teams": list(teams_map.values())}

    def save_data(self, full_data):
        config = full_data.get("config", {})
        teams_full = full_data.get("teams", [])
        self._save_json(self.config_file, config)
        teams_basic = [{"id": t["id"], "name": t["name"]} for t in teams_full]
        self._save_json(self.teams_file, teams_basic)
        # Record saving logic omitted for brevity as it remains same

    def load_rankings(self):
        return self._load_json(self.rankings_file, {})

    def load_tournament(self):
        data = self._load_json(self.tournament_file, self.default_tournament)

        # [AUTO-SEED LOGIC from rankings.json if tournament is fresh]
        matches = data.get("matches", {})
        # Check if P1 is empty to determine if it's a fresh start
        if matches.get("p1", {}).get("t1") is None:
            rankings = self.load_rankings()
            if rankings:
                teams_list = self._load_json(self.teams_file, self.default_teams)
                name_to_id = {t["name"]: t["id"] for t in teams_list}

                # Create Rank Map { "1": ID, "2": ID ... }
                rank_map = {}
                for r, name in rankings.items():
                    if name in name_to_id:
                        rank_map[str(r)] = name_to_id[name]

                # Apply Seeds
                matches["p1"]["t1"] = rank_map.get("8")
                matches["p1"]["t2"] = rank_map.get("9")

                matches["q1"]["t1"] = rank_map.get("2")
                matches["q1"]["t2"] = rank_map.get("7")

                matches["q2"]["t1"] = rank_map.get("3")
                matches["q2"]["t2"] = rank_map.get("6")

                matches["q3"]["t1"] = rank_map.get("4")
                matches["q3"]["t2"] = rank_map.get("5")

                matches["q4"]["t1"] = rank_map.get("1")
                # Q4 T2 waits for P1 Winner

                data["matches"] = matches
                data["rankings"] = rank_map
                self.save_tournament(data)

        return data

    def save_tournament(self, data):
        self._save_json(self.tournament_file, data)
