// Cases for rules/csharp.yaml. `ruleid` must be reported, `ok` must not.
using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;

public class UsersController : ControllerBase
{
    public IActionResult Sql([FromQuery] string name)
    {
        // ruleid: tl.cs.sql-injection
        var bad = new SqlCommand("SELECT * FROM users WHERE name = '" + name + "'", connection);
        // ok: tl.cs.sql-injection
        var good = new SqlCommand("SELECT * FROM users WHERE name = @name", connection);
        return Ok();
    }

    public IActionResult Run([FromQuery] string tool)
    {
        // ruleid: tl.cs.command-injection
        Process.Start(tool);
        // ok: tl.cs.command-injection
        Process.Start("notepad.exe");
        return Ok();
    }

    public IActionResult Read([FromQuery] string file)
    {
        // ruleid: tl.cs.path-traversal
        var text = File.ReadAllText(file);
        // ok: tl.cs.path-traversal
        var safe = File.ReadAllText(Path.GetFileName(file));
        return Ok();
    }

    public IActionResult Go([FromQuery] string next)
    {
        // ruleid: tl.cs.open-redirect
        return Redirect(next);
    }

    public IActionResult Home()
    {
        // ok: tl.cs.open-redirect
        return Redirect("/home");
    }

    public async Task<IActionResult> Fetch([FromQuery] string url)
    {
        // ruleid: tl.cs.ssrf
        await client.GetAsync(url);
        // ok: tl.cs.ssrf
        await client.GetAsync("https://example.com");
        return Ok();
    }

    public async Task Loops(int[] ids)
    {
        foreach (var id in ids)
        {
            // ruleid: tl.cs.query-in-loop
            db.Users.FindAsync(id);
        }
        // ok: tl.cs.query-in-loop
        await db.SaveAllAsync();
        foreach (var id in ids)
        {
            // ruleid: tl.cs.await-in-loop
            await Load(id);
        }
        // ok: tl.cs.await-in-loop
        await Task.WhenAll(ids.Select(Load));
    }

    public async Task Blocking()
    {
        // ruleid: tl.cs.blocking-call
        Thread.Sleep(1000);
        // ok: tl.cs.blocking-call
        await Task.Delay(1000);
    }

    public IActionResult Everything()
    {
        // ruleid: tl.cs.unbounded-query
        return Ok(db.Users.ToList());
    }

    public IActionResult Some()
    {
        // ok: tl.cs.unbounded-query
        return Ok(db.Users.Take(50).ToList());
    }
}
