from django.urls import path

from . import views, views_expenses, views_moliya as VM, views_report

urlpatterns = [
    path("summary/", views.SummaryView.as_view(), name="billing-summary"),
    path("accounts/", views.AccountListView.as_view(), name="billing-accounts"),
    path("accounts/<int:pk>/", views.AccountDetailView.as_view(), name="billing-account"),
    path("accounts/<int:pk>/entries/", views.EntryCreateView.as_view(), name="billing-entry-create"),
    path("entries/<int:pk>/void/", views.EntryVoidView.as_view(), name="billing-entry-void"),
    path("seats/<int:pk>/price/", views.SeatPriceView.as_view(), name="billing-seat-price"),
    path("report/", views_report.ReportView.as_view(), name="billing-report"),
    path("expenses/", views_expenses.ExpenseListView.as_view(), name="billing-expenses"),
    path("expenses/meta/", views_expenses.ExpenseMetaView.as_view(), name="billing-expenses-meta"),
    path("expenses/<int:pk>/void/", views_expenses.ExpenseVoidView.as_view(), name="billing-expense-void"),
    path("expense-categories/", views_expenses.ExpenseCategoryListView.as_view(), name="billing-expense-categories"),
    path(
        "expense-categories/<int:pk>/", views_expenses.ExpenseCategoryDetailView.as_view(), name="billing-expense-category"
    ),
    # Moliya like lc-up (part 3 of leaving lc-up, plan moliya/PLAN.md; contract moliya/API.md).
    path("moliya/meta/", VM.MoliyaMetaView.as_view(), name="billing-moliya-meta"),
    path("kassa/", VM.KassaView.as_view(), name="billing-kassa"),
    path("kassa/opening/", VM.KassaOpeningView.as_view(), name="billing-kassa-opening"),
    path("transfers/", VM.TransferListView.as_view(), name="billing-transfers"),
    path("transfers/<int:pk>/void/", VM.TransferVoidView.as_view(), name="billing-transfer-void"),
    path("salaries/", VM.SalaryListView.as_view(), name="billing-salaries"),
    path("salaries/report/", VM.SalaryReportView.as_view(), name="billing-salaries-report"),
    path("teacher-pay/", VM.TeacherPayView.as_view(), name="billing-teacher-pay"),
    path("teacher-pay/rates/", VM.TeacherPayRateView.as_view(), name="billing-teacher-pay-rates"),
    path("salaries/<int:pk>/void/", VM.SalaryVoidView.as_view(), name="billing-salary-void"),
    path("adjustments/", VM.AdjustmentListView.as_view(), name="billing-adjustments"),
    path("adjustments/<int:pk>/void/", VM.AdjustmentVoidView.as_view(), name="billing-adjustment-void"),
    path("product-types/", VM.ProductTypeListView.as_view(), name="billing-product-types"),
    path("product-types/<int:pk>/", VM.ProductTypeDetailView.as_view(), name="billing-product-type"),
    path("products/", VM.ProductListView.as_view(), name="billing-products"),
    path("products/<int:pk>/", VM.ProductDetailView.as_view(), name="billing-product"),
    path("incomes/", VM.IncomeListView.as_view(), name="billing-incomes"),
    path("incomes/<int:pk>/void/", VM.IncomeVoidView.as_view(), name="billing-income-void"),
    path("fixed-expenses/", VM.FixedListView.as_view(), name="billing-fixed-expenses"),
    path("fixed-expenses/<int:pk>/", VM.FixedDetailView.as_view(), name="billing-fixed-expense"),
    path("fixed-expenses/<int:pk>/pay/", VM.FixedPayView.as_view(), name="billing-fixed-expense-pay"),
    path("discounts/", VM.DiscountListView.as_view(), name="billing-discounts"),
    path("discounts/<int:pk>/cancel/", VM.DiscountCancelView.as_view(), name="billing-discount-cancel"),
    path("accounts/<int:pk>/note/", VM.DebtorNoteView.as_view(), name="billing-debtor-note"),
]
