// What an app of JikanDotNet asks, with only the address changed. The typed models are the check: a field
// with the wrong type fails to be read.
using System.Net;
using JikanDotNet;
using JikanDotNet.Config;
using JikanDotNet.Exceptions;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var http = new HttpClient { BaseAddress = new Uri(Environment.GetEnvironmentVariable("JIKAN_BASE")!.TrimEnd('/') + "/") };
IJikan jikan = new Jikan(new JikanClientConfiguration(), http);

static string Entries<T>(PaginatedJikanResponse<ICollection<T>> answer, int count) =>
    answer.Data.Count == count
        ? $"{answer.Data.Count} entries, {answer.Pagination.Items.Total}+"
        : throw new Exception($"expected {count} entries and not {answer.Data.Count}");

static async Task<string> Refused(HttpStatusCode status, Func<Task> call)
{
    try { await call(); }
    catch (JikanRequestException error)
    {
        return error.Message.Contains(status.ToString()) ? $"{status}" : throw new Exception($"expected {status}", error);
    }
    throw new Exception("expected the call to fail");
}

// An answer is read into the models of the library, each field with its type, before it gets here.
static string Read<T>(T? data) => data switch
{
    null => throw new Exception("expected data"),
    System.Collections.ICollection { Count: 0 } => throw new Exception("expected entries"),
    System.Collections.ICollection some => $"{some.Count} entries",
    _ => "read",
};

var checks = new Dictionary<string, Func<Task<string>>>
{
    ["an anime"] = async () => (await jikan.GetAnimeAsync(1)).Data.Titles.First().Title,
    ["an anime in full"] = async () => (await jikan.GetAnimeFullDataAsync(1)).Data.MusicThemes.Openings.First(),
    ["the cast"] = async () => (await jikan.GetAnimeCharactersAsync(1)).Data.First().Character.Name,
    ["the episodes"] = async () => (await jikan.GetAnimeEpisodesAsync(1)).Data.First().Title,
    ["a manga"] = async () => (await jikan.GetMangaAsync(2)).Data.Authors.First().Name,
    ["a manga in full"] = async () => (await jikan.GetMangaFullDataAsync(2)).Data.Relations.First().Relation,
    ["a search with q, limit and page"] = async () =>
        Entries(await jikan.SearchAnimeAsync(new AnimeSearchConfig { Query = "gundam", PageSize = 6, Page = 2 }), 6),
    ["the first page of the ranking"] = async () => Entries(await jikan.GetTopAnimeAsync(TopAnimeFilter.Airing), 25),
    ["a character search"] = async () =>
        Entries(await jikan.SearchCharacterAsync(new CharacterSearchConfig { Query = "spike", PageSize = 3 }), 3),
    ["the current season"] = async () => Entries(await jikan.GetCurrentSeasonAsync(), 25),
    ["the genres"] = async () => (await jikan.GetAnimeGenresAsync()).Data.First().Name,
    ["a random anime"] = async () => (await jikan.GetRandomAnimeAsync()).Data.Titles.First().Title,
    ["an id that does not exist"] = () => Refused(HttpStatusCode.NotFound, () => jikan.GetAnimeAsync(99999999)),
    ["a request that cannot be honoured"] = () => Refused(HttpStatusCode.BadRequest, () =>
        jikan.SearchAnimeAsync(new AnimeSearchConfig { OrderBy = AnimeSearchOrderBy.ScoredBy })),

    // Not here: what comes empty for these ids, or from a profile page nobody stored.
    ["GetRecentAnimeRecommendations()"] = async () => Read((await jikan.GetRecentAnimeRecommendationsAsync()).Data),
    ["GetRecentMangaRecommendations()"] = async () => Read((await jikan.GetRecentMangaRecommendationsAsync()).Data),
    ["GetAnimeStaff(1)"] = async () => Read((await jikan.GetAnimeStaffAsync(1)).Data),
    ["GetAnimeForumTopics(1)"] = async () => Read((await jikan.GetAnimeForumTopicsAsync(1)).Data),
    ["GetAnimeVideos(1)"] = async () => Read((await jikan.GetAnimeVideosAsync(1)).Data),
    ["GetAnimeVideosEpisodes(1)"] = async () => Read((await jikan.GetAnimeVideosEpisodesAsync(1)).Data),
    ["GetAnimePictures(1)"] = async () => Read((await jikan.GetAnimePicturesAsync(1)).Data),
    ["GetAnimeStatistics(1)"] = async () => Read((await jikan.GetAnimeStatisticsAsync(1)).Data),
    ["GetAnimeMoreInfo(1)"] = async () => Read((await jikan.GetAnimeMoreInfoAsync(1)).Data),
    ["GetAnimeRecommendations(1)"] = async () => Read((await jikan.GetAnimeRecommendationsAsync(1)).Data),
    ["GetAnimeUserUpdates(1)"] = async () => Read((await jikan.GetAnimeUserUpdatesAsync(1)).Data),
    ["GetAnimeRelations(1)"] = async () => Read((await jikan.GetAnimeRelationsAsync(1)).Data),
    ["GetAnimeThemes(1)"] = async () => Read((await jikan.GetAnimeThemesAsync(1)).Data),
    ["GetAnimeExternalLinks(1)"] = async () => Read((await jikan.GetAnimeExternalLinksAsync(1)).Data),
    ["GetAnimeStreamingLinks(1)"] = async () => Read((await jikan.GetAnimeStreamingLinksAsync(1)).Data),
    ["GetAnimeNews(1)"] = async () => Read((await jikan.GetAnimeNewsAsync(1)).Data),
    ["GetAnimeEpisode(1, 1)"] = async () => Read((await jikan.GetAnimeEpisodeAsync(1, 1)).Data),
    ["GetAnimeReviews(1, false, false)"] = async () => Read((await jikan.GetAnimeReviewsAsync(1, false, false)).Data),
    ["GetMangaCharacters(2)"] = async () => Read((await jikan.GetMangaCharactersAsync(2)).Data),
    ["GetMangaNews(2)"] = async () => Read((await jikan.GetMangaNewsAsync(2)).Data),
    ["GetMangaForumTopics(2)"] = async () => Read((await jikan.GetMangaForumTopicsAsync(2)).Data),
    ["GetMangaPictures(2)"] = async () => Read((await jikan.GetMangaPicturesAsync(2)).Data),
    ["GetMangaStatistics(2)"] = async () => Read((await jikan.GetMangaStatisticsAsync(2)).Data),
    ["GetMangaMoreInfo(2)"] = async () => Read((await jikan.GetMangaMoreInfoAsync(2)).Data),
    ["GetMangaRecommendations(2)"] = async () => Read((await jikan.GetMangaRecommendationsAsync(2)).Data),
    ["GetMangaUserUpdates(2)"] = async () => Read((await jikan.GetMangaUserUpdatesAsync(2)).Data),
    ["GetMangaRelations(2)"] = async () => Read((await jikan.GetMangaRelationsAsync(2)).Data),
    ["GetMangaExternalLinks(2)"] = async () => Read((await jikan.GetMangaExternalLinksAsync(2)).Data),
    ["GetMangaReviews(1, false, false)"] = async () => Read((await jikan.GetMangaReviewsAsync(1, false, false)).Data),
    ["GetCharacterFullData(1)"] = async () => Read((await jikan.GetCharacterFullDataAsync(1)).Data),
    ["GetCharacterAnime(1)"] = async () => Read((await jikan.GetCharacterAnimeAsync(1)).Data),
    ["GetCharacterManga(1)"] = async () => Read((await jikan.GetCharacterMangaAsync(1)).Data),
    ["GetCharacterVoiceActors(1)"] = async () => Read((await jikan.GetCharacterVoiceActorsAsync(1)).Data),
    ["GetCharacterPictures(1)"] = async () => Read((await jikan.GetCharacterPicturesAsync(1)).Data),
    ["GetCharacter(1)"] = async () => Read((await jikan.GetCharacterAsync(1)).Data),
    ["GetPersonFullData(1)"] = async () => Read((await jikan.GetPersonFullDataAsync(1)).Data),
    ["GetPersonAnime(1)"] = async () => Read((await jikan.GetPersonAnimeAsync(1)).Data),
    ["GetPersonVoiceActingRoles(1)"] = async () => Read((await jikan.GetPersonVoiceActingRolesAsync(1)).Data),
    ["GetPersonPictures(1)"] = async () => Read((await jikan.GetPersonPicturesAsync(1)).Data),
    ["GetPerson(1)"] = async () => Read((await jikan.GetPersonAsync(1)).Data),
    ["GetProducerFullData(1)"] = async () => Read((await jikan.GetProducerFullDataAsync(1)).Data),
    ["GetProducerExternalLinks(1)"] = async () => Read((await jikan.GetProducerExternalLinksAsync(1)).Data),
    ["GetProducer(1)"] = async () => Read((await jikan.GetProducerAsync(1)).Data),
    ["GetClubMembers(1)"] = async () => Read((await jikan.GetClubMembersAsync(1)).Data),
    ["GetClubStaff(1)"] = async () => Read((await jikan.GetClubStaffAsync(1)).Data),
    ["GetClubRelations(1)"] = async () => Read((await jikan.GetClubRelationsAsync(1)).Data),
    ["GetClub(1)"] = async () => Read((await jikan.GetClubAsync(1)).Data),
    ["GetTopManga()"] = async () => Read((await jikan.GetTopMangaAsync()).Data),
    ["GetTopCharacters()"] = async () => Read((await jikan.GetTopCharactersAsync()).Data),
    ["GetTopPeople()"] = async () => Read((await jikan.GetTopPeopleAsync()).Data),
    ["GetMangaGenres()"] = async () => Read((await jikan.GetMangaGenresAsync()).Data),
    ["GetProducers()"] = async () => Read((await jikan.GetProducersAsync()).Data),
    ["GetMagazines()"] = async () => Read((await jikan.GetMagazinesAsync()).Data),
    ["GetSeasonArchive()"] = async () => Read((await jikan.GetSeasonArchiveAsync()).Data),
    ["GetUpcomingSeason()"] = async () => Read((await jikan.GetUpcomingSeasonAsync()).Data),
    ["GetSchedule()"] = async () => Read((await jikan.GetScheduleAsync()).Data),
    ["GetRecentAnimeReviews()"] = async () => Read((await jikan.GetRecentAnimeReviewsAsync()).Data),
    ["GetRecentMangaReviews()"] = async () => Read((await jikan.GetRecentMangaReviewsAsync()).Data),
    ["GetWatchRecentEpisodes()"] = async () => Read((await jikan.GetWatchRecentEpisodesAsync()).Data),
    ["GetWatchPopularEpisodes()"] = async () => Read((await jikan.GetWatchPopularEpisodesAsync()).Data),
    ["GetWatchRecentPromos()"] = async () => Read((await jikan.GetWatchRecentPromosAsync()).Data),
    ["GetWatchPopularPromos()"] = async () => Read((await jikan.GetWatchPopularPromosAsync()).Data),
    ["GetRandomManga()"] = async () => Read((await jikan.GetRandomMangaAsync()).Data),
    ["GetRandomCharacter()"] = async () => Read((await jikan.GetRandomCharacterAsync()).Data),
    ["GetRandomPerson()"] = async () => Read((await jikan.GetRandomPersonAsync()).Data),
    ["GetSeason(2020, Season.Fall)"] = async () => Read((await jikan.GetSeasonAsync(2020, Season.Fall)).Data),
    ["GetSchedule(ScheduledDay.Monday)"] = async () => Read((await jikan.GetScheduleAsync(ScheduledDay.Monday)).Data),
    ["SearchPerson('seki')"] = async () => Read((await jikan.SearchPersonAsync("seki")).Data),
    ["SearchUser('xinil')"] = async () => Read((await jikan.SearchUserAsync("xinil")).Data),
    ["SearchManga('berserk')"] = async () => Read((await jikan.SearchMangaAsync("berserk")).Data),
    ["GetUserStatistics('Xinil')"] = async () => Read((await jikan.GetUserStatisticsAsync("Xinil")).Data),
    ["GetUserUpdates('Xinil')"] = async () => Read((await jikan.GetUserUpdatesAsync("Xinil")).Data),
};

// MyAnimeList blocks the profile pages for the server of this API: see PROFILES in check.mjs.
if (Environment.GetEnvironmentVariable("JIKAN_PROFILES") == "1")
{
    checks["GetUserProfile('Xinil')"] = async () => Read((await jikan.GetUserProfileAsync("Xinil")).Data);
    checks["GetUserFullData('Xinil')"] = async () => Read((await jikan.GetUserFullDataAsync("Xinil")).Data);
    checks["GetUserFavorites('Xinil')"] = async () => Read((await jikan.GetUserFavoritesAsync("Xinil")).Data);
    checks["GetUserAbout('Xinil')"] = async () => Read((await jikan.GetUserAboutAsync("Xinil")).Data);
    checks["GetUserRecommendations('Xinil')"] = async () => Read((await jikan.GetUserRecommendationsAsync("Xinil")).Data);
    checks["GetUserReviews('Xinil')"] = async () => Read((await jikan.GetUserReviewsAsync("Xinil")).Data);
    checks["GetUserFriends('Xinil')"] = async () => Read((await jikan.GetUserFriendsAsync("Xinil")).Data);
}

var failed = 0;
foreach (var (name, check) in checks)
{
    try { Console.WriteLine($"ok    JikanDotNet {name}: {await check()}"); }
    catch (Exception error) { failed++; Console.WriteLine($"FAIL  JikanDotNet {name}: {error}"); }
    await Task.Delay(int.Parse(Environment.GetEnvironmentVariable("JIKAN_PAUSE_MS") ?? "1200"));
}
return failed > 0 ? 1 : 0;
