namespace PcMonitor.Core;

/// <summary>Keeps the window on the screen when a page's "show everything" list is open.</summary>
public static class PageFit
{
    public const double MaxList = 300;
    public const double MinList = 120;
    public const double Gap = 8;

    /// <summary>
    /// How tall the scrolling list may be: its full height where there is room, otherwise whatever
    /// the screen has left after the rest of the window, and never too short to read. Sizes are in
    /// the window's own units; an unknown size means "do not shrink it".
    /// </summary>
    public static double ListHeight(double screenHeight, double restOfWindow)
    {
        if (double.IsNaN(screenHeight) || double.IsNaN(restOfWindow) || screenHeight <= 0) return MaxList;
        return Math.Clamp(screenHeight - restOfWindow - Gap, MinList, MaxList);
    }
}
