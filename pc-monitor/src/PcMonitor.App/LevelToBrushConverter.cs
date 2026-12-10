using System.Globalization;
using System.Windows.Data;
using System.Windows.Media;
using PcMonitor.Core;

namespace PcMonitor.App;

/// <summary>
/// Level → colour. With ConverterParameter "soft", a value that carries no judgement is shown
/// in ordinary soft text; otherwise it is grey.
/// </summary>
internal sealed class LevelToBrushConverter : IValueConverter
{
    public Brush? Green { get; set; }
    public Brush? Amber { get; set; }
    public Brush? Red { get; set; }
    public Brush? Grey { get; set; }
    public Brush? Soft { get; set; }

    public object? Convert(object value, Type targetType, object parameter, CultureInfo culture) =>
        value switch
        {
            Level.Green => Green,
            Level.Amber => Amber,
            Level.Red => Red,
            _ => parameter as string == "soft" ? Soft : Grey,
        };

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) =>
        throw new NotSupportedException();
}
