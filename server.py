from flask import Flask, request, jsonify, render_template
from utils.data_manager import DataManager
import os

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")

data_manager = DataManager(DATA_DIR)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/tournament")
def tournament():
    return render_template("tournament.html")


@app.route("/tournament/data", methods=["GET"])
def get_tournament_data():
    basic_data = data_manager.load_data()
    tour_data = data_manager.load_tournament()
    return jsonify({"teams": basic_data["teams"], "tournament": tour_data})


@app.route("/tournament/data", methods=["POST"])
def save_tournament_data():
    try:
        new_data = request.json
        data_manager.save_tournament(new_data)
        return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/rankings", methods=["GET"])
def get_rankings():
    rankings = data_manager.load_rankings()
    return jsonify(rankings)


@app.route("/data", methods=["GET"])
def get_data():
    data = data_manager.load_data()
    return jsonify(data)


@app.route("/data", methods=["POST"])
def save_data():
    try:
        new_data = request.json
        data_manager.save_data(new_data)
        return jsonify({"status": "success"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    print(f"Server running at http://localhost:5000")
    app.run(port=5000, debug=True)
