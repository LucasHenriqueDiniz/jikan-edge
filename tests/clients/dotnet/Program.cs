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
};

var failed = 0;
foreach (var (name, check) in checks)
{
    try { Console.WriteLine($"ok    JikanDotNet {name}: {await check()}"); }
    catch (Exception error) { failed++; Console.WriteLine($"FAIL  JikanDotNet {name}: {error}"); }
    await Task.Delay(1200);
}
return failed > 0 ? 1 : 0;
