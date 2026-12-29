"""What an app of jikanpy-v4 asks, with only the address changed."""

import os
import sys
import time

from jikanpy import Jikan
from jikanpy.exceptions import APIException

jikan = Jikan(selected_base=os.environ["JIKAN_BASE"])


def entries(answer, count):
    assert len(answer["data"]) == count, f"{count} entries and not {len(answer['data'])}"
    assert answer["pagination"]["items"]["count"] == count
    return [entry.get("title", entry.get("name")) for entry in answer["data"][:2]]


def refused(status, call):
    try:
        call()
    except APIException as error:
        assert error.status_code == status, f"{status} and not {error.status_code}"
        return error.error_json["type"]
    raise AssertionError("expected the call to fail")


CHECKS = {
    "an anime": lambda: jikan.anime(1)["data"]["title"],
    "an anime in full": lambda: jikan.anime(1, extension="full")["data"]["theme"]["openings"][0],
    "the cast": lambda: jikan.anime(1, extension="characters")["data"][0]["character"]["name"],
    "the episodes": lambda: jikan.anime(1, extension="episodes", page=1)["data"][0]["title"],
    "a manga": lambda: jikan.manga(2)["data"]["authors"][0]["name"],
    "a manga in full": lambda: jikan.manga(2, extension="full")["data"]["relations"][0]["relation"],
    "a search with q, limit and page": lambda: entries(
        jikan.search("anime", "gundam", page=2, parameters={"limit": 6}), 6
    ),
    "a character search": lambda: entries(jikan.search("characters", "spike", parameters={"limit": 3}), 3),
    "the ranking": lambda: entries(jikan.top(type="anime", parameters={"filter": "airing", "limit": 20}), 20),
    "the current season": lambda: entries(jikan.seasons(extension="now", parameters={"limit": 12}), 12),
    "the genres": lambda: jikan.genres(type="anime")["data"][0]["name"],
    "a random anime": lambda: jikan.random(type="anime")["data"]["title"],
    "the reviews": lambda: len(jikan.anime(1, extension="reviews")["data"]),
    "a character in full": lambda: jikan.characters(1, extension="full")["data"]["name"],
    "a person in full": lambda: jikan.people(1, extension="full")["data"]["name"],
    "a producer": lambda: jikan.producers(1)["data"]["titles"][0]["title"],
    "a club": lambda: jikan.clubs(1)["data"]["name"],
    "the week": lambda: len(jikan.schedules(day="monday")["data"]),
    "the recommendations": lambda: len(jikan.recommendations(type="anime")["data"]),
    "the episodes to watch": lambda: len(jikan.watch(extension="episodes")["data"]),
    "the statistics of a user": lambda: jikan.users("Xinil", extension="statistics")["data"]["anime"]["completed"],
    "an id that does not exist": lambda: refused(404, lambda: jikan.anime(99999999)),
    "an invalid request": lambda: refused(
        400, lambda: jikan.search("anime", "gundam", parameters={"limit": 50})
    ),
}

# MyAnimeList blocks the profile pages for the server of this API: see PROFILES in check.mjs.
if os.environ.get("JIKAN_PROFILES") == "1":
    CHECKS["a user"] = lambda: jikan.users("Xinil", extension="full")["data"]["username"]

failed = 0
for name, check in CHECKS.items():
    try:
        print(f"ok    jikanpy {name}: {check()}")
    except Exception as error:  # every check is told, whatever the one before did
        failed += 1
        print(f"FAIL  jikanpy {name}: {type(error).__name__}: {error}")
    time.sleep(float(os.environ.get("JIKAN_PAUSE_MS", 1200)) / 1000)
sys.exit(1 if failed else 0)
