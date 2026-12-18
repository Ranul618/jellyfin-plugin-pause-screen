using System;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;

namespace Jellyfin.Plugin.PauseScreen;

/// <summary>
/// Adds the pause screen script to the web client's index.html as it is served.
/// Nothing on disk is modified, so it also works with read-only web folders.
/// </summary>
public class WebClientStartupFilter : IStartupFilter
{
    private const string ScriptTag = "<script defer src=\"../PauseScreen/client.js\"></script>";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.Use(InvokeAsync);
            next(app);
        };
    }

    private static async Task InvokeAsync(HttpContext context, Func<Task> next)
    {
        var request = context.Request;
        var path = request.Path.Value ?? string.Empty;

        if (HttpMethods.IsGet(request.Method) && path.EndsWith("/PauseScreen/client.js", StringComparison.OrdinalIgnoreCase))
        {
            await WriteClientScriptAsync(context).ConfigureAwait(false);
            return;
        }

        var isIndex = HttpMethods.IsGet(request.Method)
            && (path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
                || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase));
        if (!isIndex)
        {
            await next().ConfigureAwait(false);
            return;
        }

        // Ask for the full, uncompressed page so it can be edited.
        request.Headers.Remove("Accept-Encoding");
        request.Headers.Remove("If-Modified-Since");
        request.Headers.Remove("If-None-Match");
        request.Headers.Remove("Range");

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await next().ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = originalBody;
        }

        var bytes = buffer.ToArray();
        if (context.Response.StatusCode == StatusCodes.Status200OK)
        {
            var html = Encoding.UTF8.GetString(bytes);
            var end = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
            if (end >= 0)
            {
                bytes = Encoding.UTF8.GetBytes(html.Insert(end, ScriptTag));
                context.Response.ContentLength = bytes.Length;
                context.Response.Headers.Remove("ETag");
                context.Response.Headers.Remove("Last-Modified");
                context.Response.Headers.Remove("Accept-Ranges");
                context.Response.Headers["Cache-Control"] = "no-cache";
            }
        }

        if (bytes.Length > 0)
        {
            await originalBody.WriteAsync(bytes).ConfigureAwait(false);
        }
    }

    private static async Task WriteClientScriptAsync(HttpContext context)
    {
        var defaults = JsonSerializer.Serialize(Plugin.Instance?.Configuration ?? new PluginConfiguration());
        using var stream = typeof(WebClientStartupFilter).Assembly
            .GetManifestResourceStream("Jellyfin.Plugin.PauseScreen.Web.pausescreen.js")!;
        using var reader = new StreamReader(stream);
        var script = await reader.ReadToEndAsync().ConfigureAwait(false);

        context.Response.ContentType = "application/javascript; charset=utf-8";
        context.Response.Headers["Cache-Control"] = "no-cache";
        await context.Response.WriteAsync("window.__pauseScreenDefaults=" + defaults + ";\n" + script).ConfigureAwait(false);
    }
}
